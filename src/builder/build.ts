import fs from "node:fs";
import path from "node:path";
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { load } from "../core/loader.js";
import { extract } from "./abr-extract.js";
import { readManifest, sha256 } from "./input.js";
import { build } from "./serialize.js";
import { audit } from "./audit.js";

export interface Options {
  input: string;
  out: string;
  sources: string;
  allowlist: string;
  partial: boolean;
}
const json = (obj: unknown) => JSON.stringify(obj, null, 2) + "\n";

export function buildFromAbr(opts: Options) {
  const out = path.resolve(opts.out);
  if (fs.existsSync(out)) throw Error("output already exists: " + out);
  const manifest = readManifest(opts.sources);
  if (!manifest.dataDate)
    throw Error("source manifest needs dataDate or master Last-Modified");
  const result = extract({
    inputDir: opts.input,
    expected: manifest.files,
    allowlistPath: opts.allowlist,
    dataDate: manifest.dataDate,
  });
  const { summary, md, detail } = audit(result);
  if (!summary.points) throw Error("empty point set");
  if (!opts.partial && (summary.prefectures !== 47 || summary.parents !== 20))
    throw Error("incomplete national input");
  if (summary.maxL1 >= 65535) throw Error("L1 capacity review required");
  const { bytes } = build(result.d);
  load(bytes, { verifyChecksum: true });
  const br = brotliCompressSync(bytes, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_LGWIN]: 22,
    },
  });
  if (!brotliDecompressSync(br).equals(bytes))
    throw Error("Brotli round-trip failed");
  const info = {
    formatVersion: "1.0",
    gridSpecId: 1,
    dataDate: manifest.dataDate,
    partial: opts.partial,
    inputs: result.sources,
    approvedCollisionsSha256: sha256(fs.readFileSync(opts.allowlist)),
    binary: {
      bytes: bytes.length,
      sha256: sha256(bytes),
      crc32: new DataView(bytes.buffer)
        .getUint32(28, true)
        .toString(16)
        .padStart(8, "0"),
    },
    brotli: { quality: 11, lgwin: 22, bytes: br.length, sha256: sha256(br) },
  };
  // Only publish a complete directory. No existing build is replaced.
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const stage = fs.mkdtempSync(out + ".stage-");
  const write = (name: string, v: string | Uint8Array) =>
    fs.writeFileSync(path.join(stage, name), v, { flag: "wx" });
  write("jrev.bin", bytes);
  write("jrev.bin.br", br);
  write("audit.md", md);
  write("audit.json", json(detail));
  write("missing-slots.json", json(result.missingSlots));
  write("manifest.json", json(info));
  fs.renameSync(stage, out);
  return { out, summary, binary: info.binary, brotli: info.brotli };
}
