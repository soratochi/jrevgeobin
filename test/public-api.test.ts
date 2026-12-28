import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";
import * as api from "../src/index.js";
import { build } from "../src/builder/serialize.js";
import { fixture } from "../src/poc/check.js";
import { Oracle } from "../src/poc/oracle.js";
import { load } from "../src/core/loader.js";

const blank: api.MutableReverseSummary = {
  status: "invalid_input",
  areaConfirmed: false,
  containment: "unverified",
  matchLevel: "none",
  pref: null,
  muni: null,
  ward: null,
  oaza: null,
  chome: null,
  lgCode: null,
  machiazaId: null,
  repLat: null,
  repLon: null,
  distanceMeters: null,
  ambiguous: false,
  candidatesTruncated: false,
};
test("entry point and returned object hide internal APIs", () => {
  assert.deepEqual(Object.keys(api).sort(), [
    "createReverseGeocoder",
    "formatMachiazaId",
  ]);
  assert.equal(api.formatMachiazaId(101), "0000101");
  const bytes = build(fixture()).bytes;
  const g = api.createReverseGeocoder(new DataView(bytes.buffer), {
    verifyChecksum: true,
  });
  assert.deepEqual(Object.keys(g), ["metadata", "lookup", "lookupInto"]);
  assert(Object.isFrozen(g.metadata));
  if (false) {
    // @ts-expect-error Ring tuning is private to benchmarks.
    api.createReverseGeocoder(bytes, { maxFastRingCap: 3 });
    // @ts-expect-error No public raw loader.
    api.load(bytes);
  }
  const a = g.lookup(35, 135.76);
  a.candidates[0]!.oaza = "mutated";
  assert.notEqual(g.lookup(35, 135.76).candidates[0]!.oaza, "mutated");
});
test("lookupInto overwrites all 16 fields even after ambiguity, miss and invalid input", () => {
  const d = fixture(18);
  Object.assign(d.points[17]!, { x: 135775000, o: 2 });
  const g = api.createReverseGeocoder(build(d).bytes);
  const out: api.MutableReverseSummary = {
    ...blank,
    areaConfirmed: true,
    containment: "inside",
    candidatesTruncated: true,
    ambiguous: true,
  };
  const cases: [number, number, api.ReverseGeocodeStatus][] = [
    [35, 135.775, "nearest_unverified"],
    [35, 135.76, "ambiguous"],
    [35, 135.775, "nearest_unverified"],
    [NaN, 0, "invalid_input"],
    [35, 135.76, "ambiguous"],
    [36, 136, "out_of_range"],
    [35, 135.775, "nearest_unverified"],
    [-0, 0, "out_of_bounds"],
  ];
  for (const [y, x, status] of cases) {
    const r = g.lookup(y, x);
    assert.deepEqual(Object.keys(r), [...Object.keys(blank), "candidates"]);
    assert.equal(g.lookupInto(y, x, out), out);
    const { candidates, ...expected } = r;
    assert.deepEqual(out, expected);
    assert.equal(out.status, status);
    assert.equal(out.areaConfirmed, false);
    assert.equal(out.containment, "unverified");
    if (status === "nearest_unverified") {
      assert.equal(out.machiazaId, 18);
      assert.equal(out.ward, "下京区");
      assert.equal(out.chome, "18丁目");
      assert.equal(out.candidatesTruncated, false);
    } else if (status === "ambiguous") {
      assert.deepEqual(out, {
        ...blank,
        status,
        matchLevel: "pref",
        pref: "京都府",
        ambiguous: true,
        candidatesTruncated: true,
      });
    } else assert.deepEqual(out, { ...blank, status });
  }
});
test("wrong input and short partial views cannot borrow bytes from the backing buffer", () => {
  for (const bad of [
    null,
    undefined,
    0,
    64,
    "JREV",
    [],
    {},
    { byteLength: 64 },
    { buffer: new ArrayBuffer(64) },
  ])
    assert.throws(
      () => api.createReverseGeocoder(bad as ArrayBuffer),
      TypeError,
    );
  const bytes = build(fixture()).bytes;
  for (const len of [0, 1, 4, 63])
    for (const short of [
      new ArrayBuffer(len),
      bytes.subarray(0, len),
      new DataView(bytes.buffer, 1, len),
    ])
      assert.throws(() => api.createReverseGeocoder(short), /truncated header/);
});
test("50km margin: outsider after 4096 ties affects promotion only inside both thresholds", () => {
  const d = fixture(4097);
  for (const p of d.points) p.o = 0;
  Object.assign(d.points[4096]!, { o: 3, y: 35440000 });
  const bytes = build(d).bytes,
    g = api.createReverseGeocoder(bytes),
    oracle = new Oracle(load(bytes), d);
  const out = { ...blank };
  for (const maxCandidates of [1, 3, 16])
    for (const [maxDistanceMeters, ambiguityMarginMeters, level] of [
      [200000, 50000, "pref"],
      [10000, 50000, "oaza"],
      [200000, 48000, "oaza"],
      [200000, 0, "oaza"],
    ] as const) {
      const opts = { maxCandidates, maxDistanceMeters, ambiguityMarginMeters };
      const result = g.lookup(35, 135.76, opts);
      assert.deepEqual(result, oracle.lookup(35, 135.76, opts));
      assert.deepEqual(
        g.lookupInto(35, 135.76, out, opts),
        oracle.lookupInto(35, 135.76, { ...blank }, opts),
      );
      assert.equal(result.matchLevel, level);
      assert(result.candidatesTruncated);
      assert.equal(result.candidates.length, maxCandidates);
    }
});
test("a late closer point invalidates an early cross-prefecture tie", () => {
  const d = fixture(4);
  // Ascending longitudes force a change of winner in the linear cell scan.
  for (const [i, p] of d.points.entries()) {
    p.o = [4, 3, 0, 1][i]!;
    p.x = [135751000, 135751000, 135759990, 135760000][i]!;
  }
  const bytes = build(d).bytes,
    g = api.createReverseGeocoder(bytes),
    oracle = new Oracle(load(bytes), d);
  for (const k of [1, 2, 3, 16])
    for (const a of [0, 1, 25, 50000]) {
      const opts = { maxCandidates: k, ambiguityMarginMeters: a };
      const r = g.lookup(35, 135.76, opts);
      assert.deepEqual(r, oracle.lookup(35, 135.76, opts));
      assert.equal(
        r.matchLevel,
        a === 0 ? "chome" : a === 50000 ? "none" : "ward",
      );
      assert.equal(
        r.candidatesTruncated,
        (a === 0 ? 1 : a === 50000 ? 4 : 2) > k,
      );
    }
});
test("accept a genuine foreign ArrayBuffer but reject a spoofed brand", () => {
  const bytes = build(fixture(1)).bytes;
  const buffer = runInNewContext("Uint8Array.from(bytes).buffer", {
    bytes,
  }) as ArrayBuffer;
  assert(!(buffer instanceof ArrayBuffer));
  assert.equal(
    api.createReverseGeocoder(buffer).lookup(35, 135.76).machiazaId,
    1,
  );
  const fake = Object.create(ArrayBuffer.prototype);
  assert.throws(() => api.createReverseGeocoder(fake), TypeError);
});
test("lazy chome labels cover suffix types 1/2/3, sentinel 0xFFFE, and margin parity", () => {
  const d = fixture(4);
  d.towns[0]!.s = 1; // 丁目
  d.towns[1]!.s = 2; // 丁
  d.towns[2]!.s = 3; // 地割
  d.towns[3]!.s = 1; // sentinel 0xFFFE inside suffixType 1
  const coords = [
    [35000000, 135760000, 0, 1],
    [35000000, 135760300, 1, 2],
    [35000000, 135760600, 2, 3],
    [35000000, 135760900, 3, 0xfffe],
  ] as const;
  coords.forEach(([y, x, o, c], i) => {
    Object.assign(d.points[i]!, { y, x, o, c, id: i + 1 });
  });
  const bytes = build(d).bytes;
  const g = api.createReverseGeocoder(bytes);
  const oracle = new Oracle(load(bytes), d);
  const out = { ...blank };
  const expectedLabels = ["1丁目", "2丁", "第3地割", null] as const;
  for (let i = 0; i < coords.length; i++) {
    const [y, x] = coords[i]!;
    const r = g.lookup(y / 1e6, x / 1e6);
    assert.equal(r.chome, expectedLabels[i]);
    assert.equal(r.matchLevel, i === 3 ? "oaza" : "chome");
    assert.deepEqual(r, oracle.lookup(y / 1e6, x / 1e6));
    g.lookupInto(y / 1e6, x / 1e6, out);
    assert.equal(out.chome, expectedLabels[i]);
    assert.equal(out.matchLevel, i === 3 ? "oaza" : "chome");
    assert.deepEqual(out, oracle.lookupInto(y / 1e6, x / 1e6, { ...blank }));
  }
  for (const ambiguityMarginMeters of [0, 25, 50, 100])
    for (const maxCandidates of [1, 3, 16]) {
      const opts = { ambiguityMarginMeters, maxCandidates };
      const r = g.lookup(35.0, 135.76045, opts);
      assert.deepEqual(r, oracle.lookup(35.0, 135.76045, opts));
      assert.deepEqual(
        g.lookupInto(35.0, 135.76045, out, opts),
        oracle.lookupInto(35.0, 135.76045, { ...blank }, opts),
      );
    }
});
