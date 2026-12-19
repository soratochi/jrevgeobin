import fs from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { createReverseGeocoder } from "../src/index.js";
const br = fs.readFileSync("data/jrev.bin.br"),
  time = process.hrtime.bigint;
const t = time(),
  buf = brotliDecompressSync(br),
  expand = Number(time() - t) / 1e6;
global.gc!();
global.gc!();
const before = process.memoryUsage(),
  start = time();
const engine = createReverseGeocoder(buf, {
  verifyChecksum: process.argv[2] === "crc",
});
const load = Number(time() - start) / 1e6;
global.gc!();
global.gc!();
const after = process.memoryUsage();
let afterWideArrayBuffers: number | undefined;
if (process.argv[3] === "wide") {
  const { candidates: _, ...out } = engine.lookup(35.68, 139.76);
  const wide = {
    maxCandidates: 16,
    maxDistanceMeters: 200000,
    ambiguityMarginMeters: 50000,
  };
  for (let i = 0; i < 100; i++) engine.lookupInto(35.68, 139.76, out, wide);
  if (out.status !== "ambiguous" || !out.candidatesTruncated)
    throw Error("wide margin check");
  global.gc!();
  global.gc!();
  afterWideArrayBuffers =
    process.memoryUsage().arrayBuffers - before.arrayBuffers;
}
console.log(
  JSON.stringify({
    expand,
    load,
    heapUsed: after.heapUsed - before.heapUsed,
    arrayBuffers: after.arrayBuffers - before.arrayBuffers,
    afterWideArrayBuffers,
    pointCount: engine.metadata.pointCount,
  }),
);
