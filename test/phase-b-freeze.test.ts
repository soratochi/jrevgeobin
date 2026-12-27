import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { WX_LUT, METER_PER_SQRT_LUT } from "../src/core/distance-lut.js";
import { requiredRingsForRadius, band } from "../src/core/distance.js";
import { Search } from "../src/core/search.js";
import { load } from "../src/core/loader.js";
import { build } from "../src/poc/build-temp-bin.js";
import { fixture } from "../src/poc/check.js";

function sha(a: Uint8Array | Uint16Array | Float64Array) {
  return createHash("sha256").update(a).digest("hex");
}
test("gridSpecId 1: both LE arrays and every latitude band", () => {
  assert.equal(
    sha(WX_LUT),
    "2ad2d4cbb46ee038c2ab77d2b1c126d5642b262577cc6a78b6fdeb242a63058d",
  );
  assert.equal(
    sha(METER_PER_SQRT_LUT),
    "b5b5b162d327a973bfe07dd6484ac037a17e5264a89e68b56d6e361fe5cd0105",
  );
  const g = new Search(load(build(fixture()).bytes));
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (let b = 0; b < 260; b++) {
    const y = 20000000 + b * 100000;
    assert.equal(band(y), b);
    assert.equal(band(y + 99999), b);
    const rings = requiredRingsForRadius(10000, b);
    counts[rings]!++;
    // Empty distant cell, exactly on a longitude edge. A cap of 5 is insufficient in northern bands.
    assert.equal(g.lookup(y / 1e6, 145).status, "out_of_range");
    assert.equal(g.stats.fallback, 0);
  }
  assert.deepEqual(counts, [0, 0, 0, 0, 61, 180, 19]);
});
test("optional sections may be skipped only after range, ID and required-column checks", () => {
  const { bytes } = build(fixture());
  const view = new DataView(bytes.buffer);
  const opt = 64 + 20 * 16;
  view.setUint32(opt, 0x701, true);
  view.setUint32(opt + 16, 0x702, true);
  assert.equal(load(bytes).c.ptFlags.length, 0);
  view.setUint32(opt + 16, 0x701, true);
  assert.throws(() => load(bytes), /duplicate/);
  view.setUint32(opt + 16, 0x702, true);
  view.setUint32(opt + 4, 416, true);
  assert.throws(() => load(bytes), /overlap/);
  view.setUint32(64, 0x703, true);
  view.setUint32(opt + 8, 0, true);
  assert.throws(() => load(bytes), /missing/);
});
test("compatible minor, incompatible major and strict writer revision", () => {
  const { bytes } = build(fixture());
  const v = new DataView(bytes.buffer);
  v.setUint16(24, 20, true);
  assert.throws(() => load(bytes));
  v.setUint16(6, 1, true);
  assert.equal(load(bytes).metadata.formatVersion, "1.1");
  v.setUint16(4, 2, true);
  assert.throws(() => load(bytes));
});
test("ABR-only, valid Gregorian date and real address slots", () => {
  const { bytes, entries } = build(fixture());
  for (const [field, value] of [
    ["id", 0],
    ["ptFlags", 1],
    ["num", 0],
    ["num", 65535],
    ["date", 20260229],
  ] as const) {
    const copy = bytes.slice();
    const off = field === "date" ? 20 : entries.find((e) => e.key === field)!.a;
    new DataView(copy.buffer).setUint32(off, value, true);
    assert.throws(() => load(copy));
  }
});
