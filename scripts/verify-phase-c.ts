import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sha256, readManifest } from "../src/builder/input.js";
import { load } from "../src/core/loader.js";
import { brotliDecompressSync } from "node:zlib";

const runDir = fs.mkdtempSync("data/phase-c-check-");
const cli = fileURLToPath(new URL("./build-jrev.js", import.meta.url));
function run(name: string) {
  const out = path.join(runDir, name);
  execFileSync(process.execPath, [cli, "--out", out], { stdio: "inherit" });
  const read = (file: string) => fs.readFileSync(path.join(out, file));
  const bytes = read("jrev.bin"),
    br = read("jrev.bin.br");
  load(bytes, { verifyChecksum: true });
  assert(brotliDecompressSync(br).equals(bytes));
  const info = JSON.parse(read("manifest.json").toString());
  assert.equal(info.binary.sha256, sha256(bytes));
  assert.equal(info.brotli.sha256, sha256(br));
  const preserved = readManifest("data/SOURCES.json");
  assert.equal(info.inputs.length, 48);
  assert.equal(preserved.files.length, info.inputs.length);
  for (const f of preserved.files)
    assert(
      info.inputs.some(
        (i: { file: string; sha256: string; bytes: number }) =>
          i.file === f.file && i.sha256 === f.sha256 && i.bytes === f.bytes,
      ),
    );
  return {
    out,
    hashes: Object.fromEntries(
      fs
        .readdirSync(out)
        .sort()
        .map((file) => [file, sha256(read(file))]),
    ),
  };
}
const a = run("A"),
  b = run("B");
assert.deepEqual(a.hashes, b.hashes);
assert.equal(
  a.hashes["jrev.bin"],
  "326594b6ab33e99bc1e968f570b5b68e6dd87726d6990904d4017f42020c7cf5",
);
const audit = JSON.parse(
  fs.readFileSync(path.join(a.out, "audit.json"), "utf8"),
);
assert.equal(
  audit.summary.noCoord,
  JSON.parse(fs.readFileSync(path.join(a.out, "missing-slots.json"), "utf8"))
    .length,
);
fs.mkdirSync("reports", { recursive: true });
fs.writeFileSync(
  "reports/phase-c-reproducibility.json",
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      builds: [a, b],
      phaseBMatch: true,
      summary: audit.summary,
    },
    null,
    2,
  ) + "\n",
);
fs.copyFileSync(path.join(a.out, "audit.md"), "reports/phase-c-audit.md");
fs.copyFileSync(path.join(a.out, "audit.json"), "reports/phase-c-audit.json");
console.log("Verified two independent builds", runDir, a.hashes);
