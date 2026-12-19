import fs from "node:fs";
import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";
import {
  createReverseGeocoder,
  type MutableReverseSummary,
  type ReverseGeocodeOptions as Opt,
} from "../index.js";
import { load } from "../core/loader.js";
import { build } from "./build-temp-bin.js";
import { Oracle } from "./oracle.js";
import { random } from "./land.js";
import { Worker, workerData, parentPort } from "node:worker_threads";
import type { Data } from "./model.js";
export function subset() {
  const d: Data = JSON.parse(fs.readFileSync("data/points.json", "utf8"));
  const map = new Map<number, number>(),
    mi = new Map<number, number>();
  const munis = d.munis.filter(
    (a, i) => [12, 25].includes(a.pref) && mi.set(i, mi.size),
  );
  for (const a of munis) if (a.parent !== 65535) a.parent = mi.get(a.parent)!;
  const towns = d.towns.filter((t, i) => mi.has(t.m) && map.set(i, map.size));
  for (const t of towns) t.m = mi.get(t.m)!;
  const points = d.points.filter((p) => map.has(p.o));
  for (const p of points) p.o = map.get(p.o)!;
  return { points, munis, towns, date: d.date };
}
export function fixture(n = 17) {
  const munis = [26100, 26104, 26106, 26201, 13101].map((lg, i) => ({
    lg,
    name: ["京都市", "中京区", "下京区", "福知山市", "千代田区"][i]!,
    flags: [1, 2, 2, 0, 4][i]!,
    pref: i === 4 ? 12 : 25,
    parent: i === 1 || i === 2 ? 0 : 65535,
  }));
  const towns = [1, 1, 2, 3, 4].map((m, i) => ({ name: "町" + i, m, s: 1 }));
  const points = Array.from({ length: n }, (_, i) => ({
    x: 135760000,
    y: 35000000,
    id: i + 1,
    c: i + 1,
    o: i < 16 ? 0 : 3,
  }));
  return { date: 20261212, munis, towns, points };
}
export const options: Opt[] = [];
for (const maxDistanceMeters of [100, 10000, 200000])
  for (const ambiguityMarginMeters of [0, 25, 100])
    for (const maxCandidates of [1, 3, 16])
      options.push({ maxDistanceMeters, ambiguityMarginMeters, maxCandidates });
options.push({
  maxDistanceMeters: 2e5,
  ambiguityMarginMeters: 5e4,
  maxCandidates: 16,
});
function shard(part: number, parts: number) {
  let seq = 0;

  const d = subset(),
    rand = random(13826),
    counts: Record<string, number> = {},
    status: Record<string, number> = {};
  let queries = 0,
    invalidOptions = 0,
    ward = 0,
    parent = 0,
    falseConfirmed = 0;
  const out = {} as MutableReverseSummary,
    ref = {} as MutableReverseSummary;
  function setup(data: Data) {
    const { bytes } = build(data),
      db = load(bytes, { verifyChecksum: true });
    if (part === 0 && data === d) fs.writeFileSync("data/13-26.bin", bytes);
    return { s: createReverseGeocoder(bytes), oracle: new Oracle(db, data) };
  }
  let { s, oracle } = setup(d);
  function check(cat: string, y: number, x: number, opts = options) {
    if (seq++ % parts !== part) return;
    if (part === 0 && !counts[cat]) console.log(cat);
    counts[cat] = (counts[cat] ?? 0) + 1;
    for (const o of opts) {
      const r = s.lookup(y, x, o),
        expected = oracle.lookup(y, x, o);
      const a = s.lookupInto(y, x, out, o),
        b = oracle.lookupInto(y, x, ref, o);
      if (
        !isDeepStrictEqual(r, expected) ||
        !isDeepStrictEqual(a, b) ||
        !isDeepStrictEqual({ ...a, candidates: r.candidates }, r)
      )
        throw Error(JSON.stringify({ cat, y, x, o, r, expected, a, b }));
      if (
        r.areaConfirmed ||
        r.containment !== "unverified" ||
        (r.ambiguous && r.machiazaId !== null) ||
        (cat === "duplicate" && !r.ambiguous)
      )
        falseConfirmed++;
      if (cat === "synthetic")
        assert(r.candidatesTruncated && r.matchLevel === "pref");
      if (cat === "invalid")
        assert.equal(
          r.status,
          Object.is(y, -0) ? "out_of_bounds" : "invalid_input",
        );
      if (r.matchLevel === "ward") ward++;
      if (r.matchLevel === "muni" && r.muni === "京都市") {
        assert.equal(r.lgCode, "261009");
        assert.equal(r.ward, null);
        parent++;
      }
      status[r.status] = (status[r.status] ?? 0) + 1;
      queries++;
    }
  }
  function repeat(n: number, f: (i: number) => void) {
    for (let i = 0; i < n; i++) f(i);
  }
  for (const pref of [12, 25]) {
    const ps = d.points.filter(
      (p) =>
        d.munis[d.towns[p.o]!.m]!.pref === pref &&
        p.y > 35.1e6 - (pref === 25 ? 1e6 : 0),
    );
    const ys = ps.map((p) => p.y / 1e6),
      xs = ps.map((p) => p.x / 1e6),
      l = Math.min(...xs) - 0.111,
      r = Math.max(...xs) + 0.111,
      b = Math.min(...ys) - 0.091,
      t = Math.max(...ys) + 0.091;
    repeat(5000, () =>
      check("random" + (pref + 1), b + rand() * (t - b), l + rand() * (r - l)),
    );
  }
  repeat(2000, () => check("sea", 20 + rand() * 15, 139 + rand() * 5));
  const exact = [{}, { maxDistanceMeters: 2e5 }];
  repeat(d.points.length, (i) => {
    const p = d.points[i]!;
    for (let y = -1; y <= 1; y++)
      for (let x = -1; x <= 1; x++)
        check("rep", (p.y + y) / 1e6, (p.x + x) / 1e6, exact);
  });
  repeat(6000, (i) => {
    const p = d.points[Math.floor(rand() * d.points.length)]!,
      j = Math.floor(i / 3) % 4,
      h = [400000, 25000, 100000, 1][j]!,
      delta = (i % 3) - 1;
    let y = Math.round(p.y / h) * h,
      x = Math.round(p.x / h) * h;
    if (j === 3) {
      y = i & 4 ? 46e6 : 20e6;
      x = i & 16 ? 154e6 : 122e6;
    }
    check("boundary", (y + delta) / 1e6, (x + delta) / 1e6);
  });
  const centers = [
    [35.67, 139.777],
    [35.716, 139.79],
    [35.01, 135.75],
    [34.993, 135.754],
    [35.0035, 135.757],
  ];
  repeat(6000, (i) => {
    const [y, x] = centers[i % 5]!;
    check("urban", y! + (rand() - 0.5) * 0.025, x! + (rand() - 0.5) * 0.035);
  });
  const islands = [
    [20.425, 136.08],
    [24.29, 153.98],
    [33.11, 139.79],
    [27.09, 142.2],
    [19.5, 136.08],
    [35.1, 129.04],
    [46.1, 154.1],
  ];
  repeat(3500, (i) => {
    const [y, x] = islands[i % 7]!;
    check(
      "island",
      y! + (i < 7 ? 0 : rand() - 0.5),
      x! + (i < 7 ? 0 : rand() - 0.5),
    );
  });
  const ordered = d.points.slice().sort((a, b) => a.y - b.y);
  repeat(ordered.length, (i) => {
    const p = ordered[i]!;
    for (let j = i + 1; j < ordered.length; j++) {
      const q = ordered[j]!,
        dy = q.y - p.y,
        dx = q.x - p.x;
      if (dy > 10000) break;
      if (dx & 1 || dy & 1 || dx * dx + dy * dy > 1e8) continue;
      check(
        dx || dy ? "midpoint" : "duplicate",
        (p.y + q.y) / 2e6,
        (p.x + q.x) / 2e6,
      );
    }
  });
  repeat(100, (i) => {
    const [y, x] = [
      [NaN, 135],
      [Infinity, 135],
      [-Infinity, 135],
      [35, NaN],
      [35, Infinity],
      [35, -Infinity],
      [91, 135],
      [-91, 135],
      [35, 181],
      [35, -181],
      [-0, +0],
    ][i % 11]!;
    check("invalid", y!, x!);
  });
  if (part === 0)
    for (const o of [
      { maxDistanceMeters: 0 },
      { maxDistanceMeters: 200001 },
      { maxCandidates: 1.5 },
      { maxCandidates: 17 },
      { maxCandidates: 0 },
      { ambiguityMarginMeters: -1 },
      { ambiguityMarginMeters: 50001 },
      { ambiguityMarginMeters: NaN },
    ])
      for (const e of [s, oracle]) {
        assert.throws(() => e.lookup(35, 135, o), RangeError);
        assert.throws(() => e.lookupInto(35, 135, out, o), RangeError);
        invalidOptions += 2;
      }
  for (let n = 17; n <= 25; n++) {
    ({ s, oracle } = setup(fixture(n)));
    repeat(n === 25 ? 24 : 22, () =>
      check(
        "synthetic",
        35 + (rand() - 0.5) * 0.001,
        135.76 + (rand() - 0.5) * 0.001,
      ),
    );
  }
  return {
    counts,
    status,
    queries,
    invalidOptions,
    ward,
    parent,
    falseConfirmed,
    mismatches: 0,
  };
}

type Result = ReturnType<typeof shard>;
if (workerData?.oracleShard)
  parentPort!.postMessage(shard(workerData.part, workerData.parts));
export async function run(parts = 6) {
  const results = await Promise.all(
    Array.from(
      { length: parts },
      (_, part) =>
        new Promise<Result>((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), {
            workerData: { oracleShard: true, part, parts },
          });
          worker.once("message", resolve);
          worker.once("error", reject);
          worker.once("exit", (code) => {
            if (code) reject(Error("worker " + code));
          });
        }),
    ),
  );
  const sum = results[0]!;
  for (const r of results.slice(1)) {
    for (const field of [
      "queries",
      "invalidOptions",
      "ward",
      "parent",
      "falseConfirmed",
      "mismatches",
    ] as const)
      sum[field] += r[field];
    for (const field of ["counts", "status"] as const)
      for (const [key, value] of Object.entries(r[field]))
        sum[field][key] = (sum[field][key] ?? 0) + value;
  }
  assert(sum.ward && sum.parent && sum.counts.synthetic === 200);
  return sum;
}
