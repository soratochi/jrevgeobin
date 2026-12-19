import fs from "node:fs";
import zlib from "node:zlib";
export interface ZipCsvEntry {
  readonly entryName: string;
  readonly content: string;
}

export function readCsvEntriesFromZip(
  zipPath: string,
  buf = fs.readFileSync(zipPath),
): ZipCsvEntry[] {
  const len = buf.byteLength;
  if (len < 22) throw new Error(`ZIP file too short: ${zipPath}`);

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
  if (eocdOffset < 0) throw new Error(`ZIP EOCD not found: ${zipPath}`);

  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const cdEntryCount = dv.getUint16(eocdOffset + 10, true);
  const cdOffset = dv.getUint32(eocdOffset + 16, true);

  const results: ZipCsvEntry[] = [];
  let ptr = cdOffset;
  for (let e = 0; e < cdEntryCount; e++) {
    if (ptr + 46 > len || dv.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error(`Invalid ZIP Central Directory: ${zipPath}`);
    }
    const crc = dv.getUint32(ptr + 16, true);
    const size = dv.getUint32(ptr + 24, true);
    if (dv.getUint16(ptr + 8, true) & 1) throw Error("encrypted ZIP");
    const method = dv.getUint16(ptr + 10, true);
    const compSize = dv.getUint32(ptr + 20, true);
    const nameLen = dv.getUint16(ptr + 28, true);
    const extraLen = dv.getUint16(ptr + 30, true);
    const commentLen = dv.getUint16(ptr + 32, true);
    const localHeaderOffset = dv.getUint32(ptr + 42, true);

    const entryName = buf
      .subarray(ptr + 46, ptr + 46 + nameLen)
      .toString("utf8");
    ptr += 46 + nameLen + extraLen + commentLen;

    if (
      !entryName.toLowerCase().endsWith(".csv") ||
      entryName.startsWith("__MACOSX/")
    ) {
      continue;
    }
    if (
      localHeaderOffset + 30 > len ||
      dv.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      throw new Error(
        `Invalid ZIP Local File Header: ${zipPath} (${entryName})`,
      );
    }
    const lNameLen = dv.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = dv.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const compSlice = buf.subarray(dataStart, dataStart + compSize);

    let rawBytes: Buffer;
    if (method === 0) rawBytes = compSlice;
    else if (method === 8) rawBytes = zlib.inflateRawSync(compSlice);
    else throw new Error(`Unsupported ZIP method (${method}): ${zipPath}`);

    if (rawBytes.length !== size || zlib.crc32(rawBytes) !== crc)
      throw Error("ZIP length/CRC: " + entryName);
    results.push({
      entryName,
      content: new TextDecoder("utf-8", { fatal: true }).decode(rawBytes),
    });
  }
  if (!results.length) throw Error("No CSV in " + zipPath);
  return results.sort((a, b) =>
    a.entryName < b.entryName ? -1 : a.entryName > b.entryName ? 1 : 0,
  );
}
