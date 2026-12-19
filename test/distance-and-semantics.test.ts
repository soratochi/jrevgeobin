import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "../src/poc/check.js";
import { build } from "../src/poc/build-temp-bin.js";
import {
  createReverseGeocoder,
  formatMachiazaId,
  Search,
} from "../src/core/search.js";
import { load } from "../src/core/loader.js";
import { prune, distance2, band } from "../src/core/distance.js";
import { WX_LUT } from "../src/core/distance-lut.js";
import { micro } from "../src/poc/abr-extract.js";
import { vincenty } from "../src/poc/vincenty.js";
test("GRS80, rounding, safe integer, pruning", () => {
  assert.equal(micro("35.9999995"), 36000000);
  assert.equal(micro("140.00000049"), 140000000);
  assert.equal(WX_LUT[band(19500000)], 457);
  assert.equal(WX_LUT[band(46000000)], 249);
  assert.equal(distance2(2e6, 3e6, 457), 6161000000000000);
  assert.equal(prune(100, 9, 16, 0), 16);
  assert.equal(prune(100, 9, 16, 2), 26);
  assert.equal(prune(20, 9, 16, 2), 20);
  assert.equal(formatMachiazaId(12), "0000012");
  assert(Math.abs(vincenty(0, 0, 0, 1) - (6378137 * Math.PI) / 180) < 0.00001);
});
for (const [o, level] of ["oaza", "ward", "muni", "pref", "none"].entries())
  test("17th competitor " + level, () => {
    const d = fixture();
    d.points[16]!.o = o;
    if (o === 4) {
      d.munis[4]!.lg = 27101;
      d.munis[4]!.pref = 26;
    }
    const g = createReverseGeocoder(build(d).bytes);
    const r = g.lookup(35, 135.76, { maxCandidates: 16 });
    assert.equal(r.matchLevel, level);
    assert.equal(r.status, "ambiguous");
    assert.equal(r.machiazaId, null);
    assert.equal(r.repLat, null);
    assert.equal(r.chome, null);
    assert.equal(r.candidates.length, 16);
    assert.equal(r.candidatesTruncated, true);
    if (o === 2) {
      assert.equal(r.lgCode, "261009");
      assert.equal(r.ward, null);
    }
    if (o === 4) assert.equal(r.pref, null);
  });
test("true outside, exact upper edge, radius and margin", () => {
  const d = fixture(2);
  Object.assign(d.points[0]!, { x: 136080000, y: 20000000 });
  Object.assign(d.points[1]!, { x: 153999999, y: 45999999 });
  for (const cap of [3, 4, 5, 6]) {
    const g = new Search(load(build(d).bytes), cap);
    assert.equal(
      g.lookup(19.5, 136.08, { maxDistanceMeters: 2e5 }).machiazaId,
      1,
    );
    assert.equal(g.stats.fallback, 1);
    assert.equal(g.lookup(46, 154).machiazaId, 2);
    assert.equal(g.lookup(-0, +0).status, "out_of_bounds");
  }
  const p = fixture(2);
  p.points[1]!.x += 25000;
  const g = createReverseGeocoder(build(p).bytes);
  assert(
    !g.lookup(35, 135.76, {
      maxDistanceMeters: 100,
      ambiguityMarginMeters: 50000,
    }).ambiguous,
  );
  assert(g.lookup(35, 135.76, { ambiguityMarginMeters: 50000 }).ambiguous);
});
