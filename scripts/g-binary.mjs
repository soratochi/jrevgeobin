import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import assert from "node:assert/strict";
import { buildFromAbr } from "../.dev/src/builder/build.js";
import { sha256 } from "../.dev/src/builder/input.js";
const sources = "config/abr-20261212.json";
const rawSource = readFileSync(sources);
const source = JSON.parse(rawSource.toString("utf8"));
assert.equal(source.dataDate, 20261212);
assert.equal(source.files.length, 48);
mkdirSync("data/phase-g", { recursive: true });
const out = join(mkdtempSync("data/phase-g/abr-"), "national");
buildFromAbr({
  out,
  sources,
  input: "data/raw",
  allowlist: "config/approved-collisions.json",
  partial: false,
});
const name = "jrevgeobin-jp-town.bin";
const files = {
  [name]: readFileSync(join(out, "jrev.bin")),
  [name + ".br"]: readFileSync(join(out, "jrev.bin.br")),
  "SOURCES.json": rawSource,
};
const hashes = Object.fromEntries(
  Object.entries(files).map(([file, data]) => [file, sha256(data)]),
);
assert.equal(
  hashes[name],
  "326594b6ab33e99bc1e968f570b5b68e6dd87726d6990904d4017f42020c7cf5",
);
assert(
  brotliDecompressSync(files[name + ".br"]).equals(files[name]),
  "Brotli round-trip mismatch",
);
mkdirSync("dist", { recursive: true });
for (const [file, data] of Object.entries(files))
  writeFileSync(join("dist", file), data);
writeFileSync(
  "dist/SHA256SUMS.txt",
  Object.entries(hashes)
    .map(([f, h]) => h + "  " + f + "\n")
    .join(""),
);
console.log({ out, hashes });

import { existsSync } from "node:fs";
import { extract } from "../.dev/src/builder/abr-extract.js";
// National tests use the raw E6 extraction order, outside both distributions.
if (!existsSync("data/points.json")) {
  const { d } = extract({inputDir:"data/raw",expected:source.files,dataDate:source.dataDate,allowlistPath:"config/approved-collisions.json"});
  writeFileSync("data/points.json",JSON.stringify(d),{flag:"wx"});
}
