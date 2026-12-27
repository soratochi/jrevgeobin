import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { readCsvEntriesFromZip } from "./zip-csv.js";
export type Source = {
  file: string;
  bytes: number;
  sha256: string;
  lastModified?: string;
};
export const sha256 = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

export function readManifest(filename: string) {
  const m = JSON.parse(fs.readFileSync(filename, "utf8")) as {
    dataDate?: number;
    files: Source[];
  };
  if (
    !Array.isArray(m.files) ||
    !m.files.length ||
    new Set(m.files.map((f) => f.file)).size !== m.files.length
  )
    throw Error("invalid source manifest");
  const master =
    m.files.find((f) => f.file === "mt_town_all.csv.zip") ??
    (m.files.length === 1 ? m.files[0] : undefined);
  if (master?.lastModified) {
    if (!/(?:GMT|UTC|Z|[+-]\d{2}:?\d{2})$/i.test(master.lastModified.trim()))
      throw Error("lastModified requires explicit timezone");
    const ms = Date.parse(master.lastModified);
    if (!Number.isFinite(ms)) throw Error("invalid lastModified");
    const date = Number(
      new Date(ms + 9 * 3600000).toISOString().slice(0, 10).replaceAll("-", ""),
    );
    if (m.dataDate !== undefined && m.dataDate !== date)
      throw Error("JST dataDate mismatch");
    m.dataDate = date;
  }
  return m;
}

// Read and hash the same buffer that will be decoded. Never pick an unlisted override.
export function* inputs(dir: string, expected?: readonly Source[]) {
  const files = fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && /\.(csv|zip|gz)$/i.test(e.name))
    .map((e) =>
      path
        .relative(dir, path.join(e.parentPath, e.name))
        .split(path.sep)
        .join("/"),
    )
    .sort();
  if (!files.length) throw Error("no ABR CSV/ZIP/GZ files: " + dir);
  const manifest = new Map(expected?.map((f) => [f.file, f]));
  if (
    expected &&
    (files.length !== expected.length || files.some((f) => !manifest.has(f)))
  )
    throw Error("input set differs from manifest");
  for (const file of files) {
    const bytes = fs.readFileSync(path.join(dir, file)),
      sha = sha256(bytes),
      ref = manifest.get(file);
    if (ref && (bytes.length !== ref.bytes || sha !== ref.sha256))
      throw Error("size or SHA-256 mismatch: " + file);
    const source = { file, bytes: bytes.length, sha256: sha };
    const entries = /\.zip$/i.test(file)
      ? readCsvEntriesFromZip(file, bytes)
      : [
          {
            entryName: file,
            content: new TextDecoder("utf8", { fatal: true }).decode(
              /\.gz$/i.test(file) ? gunzipSync(bytes) : bytes,
            ),
          },
        ];
    yield { source, entries };
  }
}
