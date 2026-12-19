import { createReverseGeocoder } from "../dist/index.js";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const api = createReverseGeocoder(readFileSync("data/phase-c/jrev.bin"), {
  verifyChecksum: true,
});
const { info, polygons, samples } = JSON.parse(
  readFileSync("data/phase-f/samples.json"),
);
const margins = [0, 25, 50, 100];
const rows = {},
  municipalities = {},
  missingCodes = new Set(
    [...samples.missing, ...samples.syntheticOnly].map((p) => p[2]),
  );
function counter() {
  return {
    n: 0,
    hit: 0,
    pref: 0,
    local: 0,
    wrong: 0,
    held: 0,
    caught: 0,
    wrongSingle: 0,
    correctSingle: 0,
    noHit: 0,
  };
}
function add(v, truth, base, hold) {
  v.n++;
  if (!base) {
    v.noHit++;
    return;
  }
  v.hit++;
  if (hold) v.held++;
  if (!truth) return;
  if (base.slice(0, 2) === truth.slice(0, 2)) v.pref++;
  if (base === truth) {
    v.local++;
    if (!hold) v.correctSingle++;
  } else {
    v.wrong++;
    if (hold) v.caught++;
    else v.wrongSingle++;
  }
}
for (const [key, points] of Object.entries(samples)) {
  const extra = ["missing", "syntheticOnly"].includes(key);
  const layer = key.startsWith("sea") ? "sea" : "land";
  for (const [y, x, truth] of points) {
    const levels = extra ? [key, "missing72"] : [key, layer, "all"];
    if (!extra && truth)
      levels.push(missingCodes.has(truth) ? "landMissing" : "landCovered");
    const base = api.lookup(y, x).candidates[0]?.lgCode.slice(0, 5);
    for (const margin of margins) {
      const r = api.lookup(y, x, { ambiguityMarginMeters: margin });
      assert(!r.areaConfirmed && r.containment === "unverified");
      assert.equal(base, r.candidates[0]?.lgCode.slice(0, 5));
      for (const name of levels) {
        const row = (rows[name] ??= {});
        add((row[margin] ??= counter()), truth, base, r.ambiguous);
      }
      if (extra)
        add(
          ((municipalities[truth] ??= {})[margin] ??= counter()),
          truth,
          base,
          r.ambiguous,
        );
    }
  }
}
assert.equal(rows.all[0].n, 50000);
assert.equal(Object.keys(municipalities).length, 72);
for (const group of Object.values(rows)) {
  let previous = -1,
    caught = -1;
  for (const m of margins) {
    const v = group[m];
    assert(v.held >= previous && v.caught >= caught && v.hit + v.noHit === v.n);
    previous = v.held;
    caught = v.caught;
    v.holdRate = v.held / v.n;
    v.recall = v.wrong ? v.caught / v.wrong : null;
  }
}
console.log(JSON.stringify({ info, polygons, margins, rows, municipalities }));
