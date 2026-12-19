import { readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { createReverseGeocoder } from "../dist/index.js";
import assert from "node:assert/strict";
const mode = process.argv[2],
  now = () => performance.now();
if (mode === "memory") {
  const query = readFileSync("data/phase-f/mix.bin");
  const q = new Float64Array(query.buffer, query.byteOffset, 200000);
  const snap = () => {
    global.gc();
    global.gc();
    const { arrayBuffers, heapUsed, rss } = process.memoryUsage();
    return { arrayBuffers, heapUsed, rss };
  };
  snap();
  const before = snap();
  const bytes = readFileSync("data/phase-c/jrev.bin");
  const binary = snap();
  const geo = createReverseGeocoder(bytes);
  const loaded = snap();
  function run(n) {
    let hits = 0;
    for (let i = 0; i < n; i += 2)
      if (geo.lookup(q[i], q[i + 1]).machiazaId !== null) hits++;
    return hits;
  }
  run(20000);
  const records = new Float64Array(40);
  const warm = snap();
  for (let i = 1; i <= 10; i++) {
    const hits = run(q.length);
    const s = snap();
    records.set([hits, s.arrayBuffers, s.heapUsed, s.rss], (i - 1) * 4);
  }
  const preContinuous = snap();
  let total = 0;
  for (let i = 0; i < 10; i++) total += run(q.length);
  const continuous = snap();
  const series = Array.from({ length: 10 }, (_, i) => ({
    calls: (i + 1) * 100000,
    hits: records[i * 4],
    arrayBuffers: records[i * 4 + 1],
    heapUsed: records[i * 4 + 2],
    rss: records[i * 4 + 3],
  }));
  assert.equal(total, series[0].hits * 10);
  // Retain the engine and its backing buffer through the final GC.
  assert.equal(geo.metadata.pointCount, 183387);
  console.log(
    JSON.stringify({
      before,
      binary,
      loaded,
      warm,
      series,
      preContinuous,
      continuous,
      continuousGrowth: continuous.heapUsed - preContinuous.heapUsed,
      delta: Object.fromEntries(
        Object.keys(before).map((k) => [k, loaded[k] - before[k]]),
      ),
      growth: series.at(-1).heapUsed - warm.heapUsed,
    }),
  );
} else {
  const br = readFileSync("data/phase-c/jrev.bin.br");
  const t0 = now(),
    raw = brotliDecompressSync(br),
    t1 = now();
  const api = createReverseGeocoder(raw, { verifyChecksum: mode === "on" }),
    t2 = now();
  const first = api.lookup(35.681236, 139.767125),
    t3 = now();
  assert(first.candidates.length);
  console.log(
    JSON.stringify({
      expand: t1 - t0,
      init: t2 - t1,
      lookup: t3 - t2,
      total: t3 - t0,
    }),
  );
}
