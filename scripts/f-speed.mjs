import { readFileSync } from "node:fs";
import { createReverseGeocoder } from "../dist/index.js";
import assert from "node:assert/strict";
const api = createReverseGeocoder(readFileSync("data/phase-c/jrev.bin"));
const time = process.hrtime.bigint;
function stats(arr) {
  arr.sort((a, b) => a - b);
  const n = arr.length,
    p = (q) => arr[Math.ceil(n * q) - 1];
  return {
    n,
    mean: arr.reduce((a, b) => a + b, 0) / n,
    p50: p(0.5),
    p95: p(0.95),
    p99: p(0.99),
  };
}
function bench(name, into) {
  const file = readFileSync("data/phase-f/" + name + ".bin");
  const q = new Float64Array(file.buffer, file.byteOffset, file.length / 8);
  const wide = name === "offshore",
    opt = wide ? { maxDistanceMeters: 200000 } : undefined;
  const out = {};
  const call = into
    ? (i) => api.lookupInto(q[i], q[i + 1], out, opt)
    : (i) => api.lookup(q[i], q[i + 1], opt);
  function batch(seq) {
    const start = time();
    let sum = 0;
    for (let j = 0; j < seq.length; j++) sum += call(seq[j]).status.length;
    const elapsed = Number(time() - start) / 1e9;
    return { rate: seq.length / elapsed, sum };
  }
  const all = Uint32Array.from({ length: q.length / 2 }, (_, i) => 2 * i);
  const us = new Float64Array(all.length),
    hit = [],
    miss = [];
  global.gc();
  for (let i = 0; i < 10000; i++) call(all[i]);
  for (let j = 0; j < all.length; j++) {
    const i = all[j],
      t = time(),
      r = call(i);
    us[j] = Number(time() - t) / 1000;
    if (wide) (r.candidates.length ? hit : miss).push(i);
  }
  function summarize(seq) {
    const runs = Array.from({ length: 5 }, () => batch(seq));
    assert(runs.every((v) => v.sum === runs[0].sum));
    const rates = runs.map((r) => r.rate);
    return {
      ...stats(Array.from(seq, (i) => us[i / 2])),
      rates,
      perSecond: stats(rates.slice()).p50,
    };
  }
  const result = summarize(all);
  if (wide) {
    result.hit = summarize(Uint32Array.from(hit));
    result.miss = summarize(Uint32Array.from(miss));
  }
  return result;
}
console.log(
  JSON.stringify({
    mix: bench("mix", false),
    dense: bench("dense", false),
    offshore: bench("offshore", false),
    forward: bench("forward", false),
    into: bench("forward", true),
  }),
);
