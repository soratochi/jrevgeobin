import { createReverseGeocoder } from "../src/index.js";
import test from "node:test";
import assert from "node:assert/strict";
import { load } from "../src/core/loader.js";
import { fixture } from "../src/poc/check.js";
import { build } from "../src/poc/build-temp-bin.js";
const d = fixture();
d.points[1]!.x++;
const { bytes, entries } = build(d);
const offset = (key: string) => entries.find((e) => e.key === key)!.a;
const cases: [string, number, number, number?][] = [
  ["unaligned length", 12, bytes.length - 1],
  ["section count overflow", 24, 0xffff, 2],
  ["length overflow", 72, 0xffffffff],
  ["offset overflow", 68, 0xffffffff],
  ["overflow", 68, 0xfffffff8],
  ["overlap", 84, 416],
  ["duplicate logical id", 80, 256],
  ["unknown required", 64, 0x8000abcd],
  ["base", offset("base"), 1],
  ["csr", offset("start"), 1],
  ["latitude", offset("coord"), 25000 << 16],
  ["longitude", offset("coord"), 25000, 2],
  ["unsorted", offset("coord"), 10001, 2],
  ["town index", offset("town"), 99],
  ["suffix", offset("suffix"), 4, 1],
  ["pref", offset("pref"), 47, 1],
  ["parent", offset("parent") + 2, 2, 2],
  ["zero MUNI name", offset("mn"), 1],
  ["zero OAZA name", offset("on"), 0],
  ["span", offset("on"), 0xffffffff],
  ["flags", 8, 12],
  ["point flags", offset("ptFlags"), 128, 1],
  ["MBR", offset("south"), 1],
];
for (const [name, pos, value, width] of cases)
  test(name, () => {
    const copy = bytes.slice(),
      v = new DataView(copy.buffer);
    if (width === 1) v.setUint8(pos, value);
    else if (width === 2) v.setUint16(pos, value, true);
    else v.setUint32(pos, value, true);
    assert.throws(() => load(copy));
  });
test("optional checksum", () => {
  const b = bytes.slice();
  b[offset("meta")]! ^= 1;
  load(b);
  assert.throws(() => load(b, { verifyChecksum: true }), /CRC/);
});
test("partial aligned and odd Buffer views", () => {
  for (const n of [1, 8]) {
    const b = Buffer.alloc(n + bytes.length + 8);
    b.set(bytes, n);
    const part = b.subarray(n, n + bytes.length);
    const db = load(part, { verifyChecksum: true });
    assert.equal(db.c.pool.buffer === b.buffer, n === 8);
    assert.throws(() => load(part.subarray(0, -8)));
  }
});
test("geographic limits and signed zero", () => {
  const api = createReverseGeocoder(bytes);
  for (const [y, x] of [
    [90.0001, 140],
    [-90.0001, 140],
    [35, -180.0001],
    [35, 180.0001],
    [NaN, 140],
    [35, Infinity],
    [-Infinity, 140],
  ] as const)
    assert.equal(api.lookup(y, x).status, "invalid_input");
  assert.equal(api.lookup(-0, +0).status, "out_of_bounds");
});
test("decreasing CSR starts", () => {
  const b = bytes.slice();
  new DataView(b.buffer).setUint16(offset("start") + 2, 1, true);
  assert.throws(() => load(b), /csr/);
});
test("decreasing block offsets", () => {
  const data = fixture();
  data.points[0]!.y += 400000;
  data.points[1]!.y += 800000;
  const { bytes, entries } = build(data);
  const base = entries.find((e) => e.key === "base")!.a;
  new DataView(bytes.buffer).setUint32(base + 8, 1, true);
  assert.throws(() => load(bytes), /base/);
});
