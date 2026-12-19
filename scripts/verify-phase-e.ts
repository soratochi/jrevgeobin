import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Worker } from "node:worker_threads";
import os from "node:os";
import { brotliDecompressSync } from "node:zlib";
import { createReverseGeocoder } from "../src/index.js";
import { load } from "../src/core/loader.js";
import { formatLgCode6 } from "../src/core/pref.js";
import type { Data } from "../src/builder/model.js";
import { source } from "../src/poc/land.js";
import { forward } from "./e-forward.js";
import { generate, groups, options, seed, type Q } from "./e-samples.js";
import type { Batch } from "./e-worker.js";
import { report } from "./e-report.js";
const start = performance.now(),
  started = new Date().toISOString();
const sha = (p: string) =>
  createHash("sha256").update(readFileSync(p)).digest("hex");
const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const bin = "data/phase-c/jrev.bin",
  br = bin + ".br",
  points = "data/points.json",
  manifest = "data/phase-c/manifest.json",
  audit = "reports/phase-c-audit.json";
const pinned = Array.from(
  readFileSync("HANDOFF_PHASE_E.md", "utf8").matchAll(
    /\|([^|\r\n]+)\|([a-f0-9]{64})\|/g,
  ),
  (m) => [m[1]!, m[2]!] as const,
);
assert.equal(pinned.length, 4);
const hashes = Object.fromEntries(
  [
    ...pinned.map(([file]) => file),
    source,
    audit,
    manifest,
    "../jgeobin/dist/index.js",
  ].map((file) => [file, sha(file)]),
);
for (const [file, h] of pinned) assert.equal(hashes[file], h, file);
const m = json(manifest),
  raw = readFileSync(bin),
  compressed = readFileSync(br),
  expanded = brotliDecompressSync(compressed);
assert.deepEqual(
  [m.gridSpecId, m.formatVersion, m.partial, m.inputs.length, m.dataDate],
  [1, "1.0", false, 48, 20261212],
);
assert.equal(
  m.binary.crc32,
  raw.readUInt32LE(28).toString(16).padStart(8, "0"),
);
assert.deepEqual(
  [m.binary.bytes, m.binary.sha256, m.brotli.bytes, m.brotli.sha256],
  [raw.length, hashes[bin], compressed.length, hashes[br]],
);
assert(raw.equals(expanded));
const d: Data = json(points),
  { c, metadata } = load(raw, { verifyChecksum: true });
for (const bytes of [raw, expanded])
  assert.deepEqual(
    createReverseGeocoder(bytes, { verifyChecksum: true }).metadata,
    metadata,
  );
assert.deepEqual(
  [
    metadata.dataDate,
    metadata.formatVersion,
    metadata.muniCount,
    metadata.oazaCount,
    metadata.pointCount,
  ],
  [20261212, "1.0", 1912, 132427, 183387],
);
assert.deepEqual(
  [
    d.date,
    d.munis.length,
    d.towns.length,
    d.points.length,
    new Set(d.munis.map((x) => x.pref)).size,
  ],
  [20261212, 1912, 132427, 183387, 47],
);
const parents = d.munis.filter((x) => x.flags === 1);
assert.equal(parents.length, 20);
const decode = (s: number) =>
  String.fromCharCode(
    ...c.pool.subarray(s & 0xffffff, (s & 0xffffff) + (s >>> 24)),
  );
d.munis.forEach((v, i) =>
  assert.deepEqual(
    [v.name, v.lg, v.pref, v.parent, v.flags],
    [decode(c.mn[i]!), c.lg[i], c.pref[i], c.parent[i], c.flags[i]],
  ),
);
d.towns.forEach((v, i) =>
  assert.deepEqual(
    [v.name, v.m, v.s],
    [decode(c.on[i]!), c.muni[i], c.suffix[i]],
  ),
);
// Reconstruct absolute E6 from the two CSR layers, matching each raw row once.
const remaining = new Set(
  d.points.map((p) => [p.y, p.x, p.o, p.id, p.c].join("/")),
);
assert.equal(remaining.size, d.points.length);
c.dir.forEach((b, l) => {
  if (b < 0) return;
  for (let k = 0; k < 256; k++) {
    const a = c.base[b]!,
      s = 256 * b + k,
      end = k === 255 ? c.base[b + 1]! : a + c.start[s + 1]!;
    for (let i = a + c.start[s]!; i < end; i++) {
      const y =
        20e6 +
        Math.floor(l / 80) * 400000 +
        Math.floor(k / 16) * 25000 +
        (c.coord[i]! >>> 16);
      const x =
        122e6 + (l % 80) * 400000 + (k % 16) * 25000 + (c.coord[i]! & 65535);
      assert(
        remaining.delete([y, x, c.town[i], c.id[i], c.num[i]].join("/")),
        "point " + i,
      );
    }
  }
});
assert.equal(remaining.size, 0);
console.log("Verified inputs", metadata);
const { queries, ...samples } = generate(d, json(audit));
const workers = Number(process.env.PHASE_E_WORKERS ?? 4);
assert(Number.isInteger(workers) && workers > 0 && workers <= 64);
const unique = new Map<string, Q[]>();
for (const q of queries) {
  const key = q.y + "/" + q.x;
  if (!unique.has(key)) unique.set(key, []);
  unique.get(key)!.push(q);
}
const partitions = Array.from({ length: workers }, (): Q[][] => []);
let cursor = 0;
for (const qs of unique.values()) partitions[cursor++ % workers]!.push(qs);
const t0 = performance.now();
const cross = await forward(d);
const t1 = performance.now();
console.log(
  cross,
  "inputs",
  queries.length,
  "unique",
  unique.size,
  "workers",
  workers,
);
const batches = await Promise.all(
  partitions.map(
    (workerData) =>
      new Promise<Batch>((resolve, reject) => {
        const worker = new Worker(new URL("./e-worker.js", import.meta.url), {
          workerData,
        });
        let result: Batch;
        worker.on("message", (r) => (result = r));
        worker.on("error", reject);
        worker.on("exit", (code) => {
          if (code || !result) reject(Error("worker exit " + code));
          else resolve(result);
        });
      }),
  ),
);
const counts: Batch["counts"] = { mismatch: 0, falseConfirmed: 0 },
  examples: Batch["examples"] = {};
for (const b of batches) {
  for (const [key, n] of Object.entries(b.counts))
    counts[key] = (counts[key] ?? 0) + n;
  for (const [key, ex] of Object.entries(b.examples))
    if (!examples[key] || ex.n < examples[key]!.n) examples[key] = ex;
}
const cities = parents.map((p) => ({
  name: p.name,
  lg: formatLgCode6(p.lg),
  ward: counts["ward/" + formatLgCode6(p.lg)] ?? 0,
  city: counts["city/" + formatLgCode6(p.lg)] ?? 0,
}));
const routes = ["raw/lookup", "raw/lookupInto", "br/lookup", "br/lookupInto"];
const conditions = queries.reduce((n, q) => n + (q.full ? 37 : 4), 0);
const matrix = [...options, "default"].map((option, i) => ({
  option,
  total: counts["option/" + i] ?? 0,
  groups: groups.map((g) => counts[g + "/" + i] ?? 0),
}));
const failures = batches.flatMap((b) => b.failures);
const checks = {
  equality: counts.mismatch === 0 && counts.falseConfirmed === 0,
  routes:
    routes.every((key) => counts[key] === conditions) &&
    counts.conditions === conditions &&
    counts.scans === unique.size,
  options:
    matrix.every(
      (row) =>
        row.groups.every((n) => n > 0) &&
        row.groups.reduce((a, b) => a + b) === row.total,
    ) && matrix.reduce((n, r) => n + r.total, 0) === conditions,
  coverage:
    cities.every((c) => c.ward && c.city) &&
    counts.duplicateAmbiguous === 18 * 37 &&
    [
      "crossPref",
      "large",
      "hidden",
      "midpointExact",
      "outsideHit",
      "radiusClipped",
    ].every((key) => counts[key]! > 0),
  forward: cross.failed === 0 && cross.over === 0 && cross.maxMeters <= 7.6,
};
const end = performance.now();
const metrics = {
  pass: Object.values(checks).every(Boolean),
  checks,
  started,
  env: {
    node: process.version,
    os: os.type() + " " + os.release(),
    arch: process.arch,
    cpu: os.cpus()[0]!.model,
    logical: os.cpus().length,
  },
  seed,
  workers,
  hashes,
  metadata,
  samples,
  inputs: queries.length,
  unique: unique.size,
  conditions,
  calls: routes.reduce((n, key) => n + counts[key]!, 0),
  groups,
  routes,
  matrix,
  cities,
  counts,
  examples,
  maxTies: Math.max(...batches.map((b) => b.maxTies)),
  cross,
  failures,
  ms: {
    prepare: t0 - start,
    forward: t1 - t0,
    reverse: end - t1,
    total: end - start,
  },
};
writeFileSync("reports/phase-e-metrics.json", JSON.stringify(metrics, null, 2));
report(metrics);
console.log(checks, metrics.ms, "failures", failures.length);
assert(metrics.pass);
export type Metrics = typeof metrics;
