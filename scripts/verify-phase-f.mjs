import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";
import { brotliDecompressSync, gzipSync } from "node:zlib";
import { createReverseGeocoder } from "../dist/index.js";
import { schema } from "../dist/core/loader.js";
import { report } from "./f-report.mjs";
const start = performance.now();
const json = (f) => JSON.parse(readFileSync(f));
const hash = (b) => createHash("sha256").update(b).digest("hex");
const env = {
  utc: new Date().toISOString(),
  os: os.type() + " " + os.release(),
  cpu: os.cpus()[0].model.trim(),
  arch: process.arch,
  threads: os.cpus().length,
  ram: os.totalmem(),
  node: process.version,
  zlib: process.versions.zlib,
};
const manifest = json("data/phase-c/manifest.json");
const bin = "data/phase-c/jrev.bin",
  br = bin + ".br";
const raw = readFileSync(bin),
  compressed = readFileSync(br);
const phaseE = json("reports/phase-e-metrics.json");
assert(phaseE.pass);
for (const file of [
  bin,
  br,
  "data/points.json",
  "reports/phase-c-audit.json",
  "../jgeobin/dist/index.js",
  "../jgeobin/dist/jgeobin-jp-town.bin",
])
  assert.equal(hash(readFileSync(file)), phaseE.hashes[file]);
assert(brotliDecompressSync(compressed).equals(raw));
assert.equal(manifest.brotli.quality, 11);
assert.equal(manifest.binary.sha256, hash(raw));
assert.equal(manifest.brotli.sha256, hash(compressed));
const metadata = createReverseGeocoder(raw, { verifyChecksum: true }).metadata;
assert.deepEqual(metadata, phaseE.metadata);
const count = raw.readUInt16LE(24);
assert.equal(count, 22);
const sections = [];
let next = 64 + count * 16;
for (let j = 0; j < count; j++) {
  const offset = 64 + 16 * j,
    id = raw.readUInt32LE(offset) & 0x7fffffff;
  const key = Object.entries(schema(0, 0, 0, 0, 0)).find(
    ([, v]) => v[0] === id,
  )[0];
  const bytes = raw.readUInt32LE(offset + 8);
  sections.push({
    key,
    id,
    offset: raw.readUInt32LE(offset + 4),
    bytes,
    count: raw.readUInt32LE(offset + 12),
  });
  next += bytes;
}
const capacity = {
  raw: raw.length,
  br: compressed.length,
  gzip: gzipSync(raw, { level: 9 }).length,
  sections,
  header: 64 + count * 16,
  padding: raw.length - next,
};
const run = (file, ...args) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      ["--expose-gc", "scripts/" + file + ".mjs", ...args],
      { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
    ),
  );
console.log("Phase F / N03");
execFileSync(process.env.PYTHON ?? "python", ["-u", "scripts/f-geo.py"], {
  stdio: "inherit",
});
execFileSync(process.execPath, ["scripts/f-input.mjs"], { stdio: "inherit" });
const inputs = Object.fromEntries(
  ["samples.json", "mix.bin", "dense.bin", "offshore.bin", "forward.bin"].map(
    (name) => [name, hash(readFileSync("data/phase-f/" + name))],
  ),
);
const cold = { off: [], on: [] };
for (let i = 0; i < 5; i++)
  for (const mode of ["off", "on"]) cold[mode].push(run("f-isolated", mode));
const memory = run("f-isolated", "memory");
console.log("Phase F / latency & throughput");
const speed = run("f-speed");
const regular = [speed.mix, speed.dense, speed.forward, speed.into];
const checks = {
  brotli: capacity.br <= 3 * 2 ** 20,
  binary: capacity.raw <= 10 * 2 ** 20,
  mean: regular.every((s) => s.mean <= 5),
  throughput: regular.every((s) => s.perSecond >= 200000),
  heap: memory.delta.heapUsed <= 2 ** 20,
  p99: regular.every((s) => s.p99 <= 15),
};
console.log(checks);
const geo = run("f-accuracy");
const runtimes = run("f-runtime");
const metrics = {
  env,
  metadata,
  hashes: phaseE.hashes,
  inputs,
  seed: 20261212,
  capacity,
  cold,
  memory,
  speed,
  geo,
  runtimes,
  checks,
  elapsed: (performance.now() - start) / 1000,
};
writeFileSync("reports/phase-f-metrics.json", JSON.stringify(metrics, null, 2));
report(metrics);
assert(Object.values(checks).every(Boolean));
