import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";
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
test("national 20261212 writer matches the independent Phase A binary fingerprint", () => {
  const { bytes } = build(JSON.parse(readFileSync("data/points.json", "utf8")));
  assert.equal(
    sha(bytes),
    "326594b6ab33e99bc1e968f570b5b68e6dd87726d6990904d4017f42020c7cf5",
  );
  const db = load(bytes, { verifyChecksum: true });
  assert.equal(db.blocks.length, 423);
  assert.equal(db.metadata.pointCount, 183387);
  const v = new DataView(bytes.buffer);
  const copy = bytes.slice();
  copy.fill(0, 28, 32);
  assert.equal(v.getUint32(28, true), crc32(copy));
  const ids = [
    0x100, 0x200, 0x201, 0x202, 0x203, 0x204, 0x300, 0x301, 0x302, 0x400, 0x401,
    0x402, 0x403, 0x404, 0x405, 0x406, 0x500, 0x501, 0x502, 0x503, 0x504, 0x600,
  ];
  const widths = [
    2, 4, 2, 2, 1, 1, 4, 2, 1, 2, 4, 4, 4, 4, 4, 2, 4, 4, 2, 4, 1, 1,
  ];
  let pos = 416;
  ids.forEach((id, i) => {
    const offset = 64 + 16 * i;
    assert.equal(v.getUint32(offset, true), id + (i < 20 ? 2 ** 31 : 0));
    assert.equal(v.getUint32(offset + 4, true), pos);
    const len = v.getUint32(offset + 8, true);
    assert.equal(len, v.getUint32(offset + 12, true) * widths[i]!);
    const end = pos + len;
    pos = 8 * Math.ceil(end / 8);
    assert(bytes.subarray(end, pos).every((b) => b === 0));
  });
  assert.equal(pos, bytes.length);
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
