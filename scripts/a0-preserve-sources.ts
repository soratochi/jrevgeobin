import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

interface LocalSourceFileRecord {
  readonly file: string;
  readonly bytes: number;
  readonly mtimeIso: string;
  readonly sha256: string;
}

interface LocalSourcesManifest {
  readonly generatedAt: string;
  readonly rawDir: string;
  readonly fileCount: number;
  readonly files: readonly LocalSourceFileRecord[];
}

interface JGeoBinSourceFileRecord {
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
}

interface JGeoBinSourcesManifest {
  readonly dataDate?: number | null;
  readonly files: readonly JGeoBinSourceFileRecord[];
}

function sha256File(filePath: string): { bytes: number; mtimeIso: string; sha256: string } {
  const stat = fs.statSync(filePath);
  const buf = fs.readFileSync(filePath);
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  return {
    bytes: stat.size,
    mtimeIso: stat.mtime.toISOString(),
    sha256,
  };
}

function readFirstCsvLinesFromZip(zipPath: string, maxLines: number): { entryName: string; lines: string[] } {
  const buf = fs.readFileSync(zipPath);
  const len = buf.byteLength;
  if (len < 22) {
    throw new Error(`ZIP file too short: ${zipPath}`);
  }

  const searchStart = Math.max(0, len - 65557);
  let eocdOffset = -1;
  for (let i = len - 22; i >= searchStart; i--) {
    if (
      buf[i] === 0x50 &&
      buf[i + 1] === 0x4b &&
      buf[i + 2] === 0x05 &&
      buf[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error(`ZIP EOCD not found: ${zipPath}`);
  }

  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const cdEntryCount = dv.getUint16(eocdOffset + 10, true);
  const cdOffset = dv.getUint32(eocdOffset + 16, true);

  let ptr = cdOffset;
  for (let e = 0; e < cdEntryCount; e++) {
    if (ptr + 46 > len || dv.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error(`Invalid ZIP Central Directory: ${zipPath}`);
    }
    const method = dv.getUint16(ptr + 10, true);
    const compSize = dv.getUint32(ptr + 20, true);
    const nameLen = dv.getUint16(ptr + 28, true);
    const extraLen = dv.getUint16(ptr + 30, true);
    const commentLen = dv.getUint16(ptr + 32, true);
    const localHeaderOffset = dv.getUint32(ptr + 42, true);

    const entryName = buf.subarray(ptr + 46, ptr + 46 + nameLen).toString("utf8");
    ptr += 46 + nameLen + extraLen + commentLen;

    if (!entryName.toLowerCase().endsWith(".csv") || entryName.startsWith("__MACOSX/")) {
      continue;
    }
    if (localHeaderOffset + 30 > len || dv.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error(`Invalid ZIP Local File Header: ${zipPath} (${entryName})`);
    }
    const lNameLen = dv.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = dv.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const compSlice = buf.subarray(dataStart, dataStart + compSize);

    let rawBytes: Buffer;
    if (method === 0) {
      rawBytes = compSlice;
    } else if (method === 8) {
      rawBytes = zlib.inflateRawSync(compSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}): ${zipPath}`);
    }

    const text = rawBytes.toString("utf8").replace(/^\uFEFF/, "");
    const lines = text.split(/\r?\n/).slice(0, maxLines);
    return { entryName, lines };
  }

  throw new Error(`No CSV entry found in ZIP: ${zipPath}`);
}

function main(): void {
  const projectRoot = process.cwd();
  const rawDir = path.join(projectRoot, "data", "raw");
  const outPath = path.join(projectRoot, "data", "SOURCES.json");
  const jgeobinSourcesPath =
    process.env["JGEOBIN_SOURCES_PATH"] ??
    path.resolve("../jgeobin/dist/SOURCES.json");

  if (!fs.existsSync(rawDir)) {
    throw new Error(`Raw directory not found: ${rawDir}`);
  }

  const zipFiles = fs
    .readdirSync(rawDir)
    .filter((f) => f.endsWith(".csv.zip"))
    .sort((a, b) => a.localeCompare(b));

  if (zipFiles.length !== 48) {
    throw new Error(`Expected 48 .csv.zip files in ${rawDir}, found ${zipFiles.length}`);
  }

  const records: LocalSourceFileRecord[] = zipFiles.map((file) => {
    const info = sha256File(path.join(rawDir, file));
    return {
      file,
      bytes: info.bytes,
      mtimeIso: info.mtimeIso,
      sha256: info.sha256,
    };
  });

  const manifest: LocalSourcesManifest = {
    generatedAt: new Date().toISOString(),
    rawDir: "data/raw",
    fileCount: records.length,
    files: records,
  };

  fs.writeFileSync(outPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(`[A0] Saved ${records.length} source records to ${path.relative(projectRoot, outPath)}`);

  if (!fs.existsSync(jgeobinSourcesPath)) {
    throw new Error(`jgeobin SOURCES.json not found: ${jgeobinSourcesPath}`);
  }
  const jgeobinManifest = JSON.parse(
    fs.readFileSync(jgeobinSourcesPath, "utf8"),
  ) as JGeoBinSourcesManifest;

  const refMap = new Map<string, JGeoBinSourceFileRecord>();
  for (const entry of jgeobinManifest.files) {
    refMap.set(entry.file, entry);
  }

  let matched = 0;
  let mismatched = 0;
  let missingInRef = 0;

  for (const rec of records) {
    const ref = refMap.get(rec.file);
    if (!ref) {
      missingInRef++;
      console.error(`[A0] MISSING in jgeobin SOURCES.json: ${rec.file}`);
      continue;
    }
    if (ref.sha256 === rec.sha256 && ref.bytes === rec.bytes) {
      matched++;
    } else {
      mismatched++;
      console.error(
        `[A0] MISMATCH ${rec.file}: local=${rec.sha256} (${rec.bytes}B) vs ref=${ref.sha256} (${ref.bytes}B)`,
      );
    }
  }

  console.log(
    `[A0] Verification against ${jgeobinSourcesPath}: matched=${matched}, mismatched=${mismatched}, missingInRef=${missingInRef}`,
  );
  if (mismatched > 0 || missingInRef > 0) {
    process.exitCode = 1;
    return;
  }

  const smokeZip = path.join(rawDir, "mt_town_pos_pref13.csv.zip");
  const { entryName, lines } = readFirstCsvLinesFromZip(smokeZip, 3);
  console.log(`[A0] Smoke unzip (${path.basename(smokeZip)} -> ${entryName}), first 3 lines:`);
  lines.forEach((line, idx) => {
    console.log(`  [${idx + 1}] ${line}`);
  });
}

main();
