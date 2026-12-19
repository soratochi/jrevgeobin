import assert from "node:assert/strict";
import { land, random } from "../src/poc/land.js";
import type { Data, Point } from "../src/builder/model.js";
import { formatLgCode6 } from "../src/core/pref.js";
export const seed = 20261212;
export const options: Required<
  import("../src/index.js").ReverseGeocodeOptions
>[] = [];
for (const maxDistanceMeters of [100, 10000, 200000])
  for (const ambiguityMarginMeters of [0, 25, 100, 50000])
    for (const maxCandidates of [1, 3, 16])
      options.push({ maxDistanceMeters, ambiguityMarginMeters, maxCandidates });
export type Q = {
  n: number;
  y: number;
  x: number;
  group: string;
  label: string;
  full: boolean;
  phase: number;
};
type Audit = {
  missing: { lg: string }[];
  syntheticOnly: { lg: string }[];
  duplicateGroups: {
    latE6: number;
    lonE6: number;
    members: {
      lg: string;
      machiazaId: number;
      chomeNum: number;
      oazaIdx: number;
    }[];
  }[];
};
export const groups = [
  "uniform",
  "direct",
  "grid",
  "regions",
  "duplicate",
  "midpoint",
  "missing",
  "target",
];
export function generate(d: Data, audit: Audit) {
  const rand = random(seed),
    int = (n: number) => Math.floor(n * rand()),
    queries: Q[] = [],
    counts: Record<string, number> = {};
  const details: Record<string, Record<string, number>> = {};
  function add(
    group: string,
    label: string,
    y: number,
    x: number,
    full = false,
  ) {
    const phase = counts[group] ?? 0;
    counts[group] = phase + 1;
    const sub = (details[group] ??= {});
    sub[label] = (sub[label] ?? 0) + 1;
    queries.push({
      n: queries.length,
      y: Math.round(y),
      x: Math.round(x),
      group,
      label,
      phase: phase % 12,
      full: full || phase === 0,
    });
  }
  const muni = (p: Point) => d.munis[d.towns[p.o]!.m]!;
  for (let i = 0; i < 10000; i++)
    add("uniform", "全国", 18e6 + int(30e6 + 1), 120e6 + int(36e6 + 1));
  const sample = d.points.slice();
  for (let i = 0; i < 5556; i++) {
    const j = i + int(sample.length - i),
      p = sample[j]!;
    sample[j] = sample[i]!;
    sample[i] = p;
    for (const dy of [0, -1, 1])
      for (const dx of [0, -1, 1])
        if ((counts.direct ?? 0) < 50000)
          add(
            "direct",
            String(muni(p).pref + 1).padStart(2, "0"),
            p.y + dy,
            p.x + dx,
          );
  }
  assert.equal(Object.keys(details.direct!).length, 47);
  for (const y of [20e6, 46e6])
    for (const x of [122e6, 154e6])
      for (const v of [-1, 0, 1]) add("grid", "四隅", y + v, x + v, true);
  for (const [y, x] of [
    [19500000, 136080000],
    [20000000, 136080000],
    [24290000, 154000001],
    [46000001, 142000000],
  ] as const)
    add("grid", "外縁", y, x, true);
  for (let i = 0; i < 3328; i++) {
    const p = sample[int(sample.length)]!,
      j = i % 3,
      h = [400000, 25000, 100000][j]!;
    for (const v of [-1, 0, 1])
      add(
        "grid",
        ["L1", "L2", "緯度バンド"][j]!,
        Math.round(p.y / h) * h + v,
        j === 2 ? p.x : Math.round(p.x / h) * h + v,
      );
  }
  assert.equal(counts.grid, 10000);
  const areas: [string, number, number, number][] = [
    ["中京区", 35.01, 135.75, 0.008],
    ["下京区", 34.993, 135.754, 0.008],
    ["中央区", 35.67, 139.777, 0.008],
    ["台東区", 35.716, 139.79, 0.008],
    ["大雪山", 43.66, 142.86, 0.12],
    ["日高山脈", 42.72, 142.68, 0.1],
    ["沖ノ鳥島", 20.425, 136.08, 0.1],
    ["南鳥島", 24.29, 153.98, 0.1],
    ["与那国島", 24.455, 122.99, 0.1],
    ["父島", 27.09, 142.2, 0.1],
  ];
  for (const [name, y, x, r] of areas)
    for (let i = 0; i < 1000; i++)
      add(
        "regions",
        name,
        (y + r * (2 * rand() - 1)) * 1e6,
        (x + r * (2 * rand() - 1)) * 1e6,
      );
  const sorted = d.points.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const duplicates: Audit["duplicateGroups"] = [];
  const mids: number[][] = [];
  let eligible = 0;
  // Sample without replacement among all exact E6 midpoints. Retain additional
  // nearest cross-ward, within-ward and cross-prefecture pairs for coverage.
  type Pair = { dist: number; y: number; x: number };
  const targets = new Map<string, Pair[]>();
  function target(key: string, dist: number, p: Point, q: Point) {
    let arr = targets.get(key);
    if (!arr) {
      arr = [];
      targets.set(key, arr);
    }
    if (arr.length === 5 && dist >= arr[4]!.dist) return;
    arr.push({ dist, y: (p.y + q.y) / 2, x: (p.x + q.x) / 2 });
    arr.sort((a, b) => a.dist - b.dist);
    if (arr.length > 5) arr.pop();
  }
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]!,
      a = muni(p);
    for (let j = i + 1; j < sorted.length; j++) {
      const q = sorted[j]!,
        dy = q.y - p.y,
        dx = q.x - p.x;
      if (dy > 25000) break;
      if (Math.abs(dx) > 25000) continue;
      const dist = dx * dx + dy * dy;
      if (!dist) {
        duplicates.push({
          latE6: p.y,
          lonE6: p.x,
          members: [p, q].map((v) => ({
            lg: formatLgCode6(muni(v).lg),
            oazaIdx: v.o,
            machiazaId: v.id,
            chomeNum: v.c,
          })),
        });
        add("duplicate", "同一座標", p.y, p.x, true);
        continue;
      }
      if (dist <= 100000000 && !(dy % 2) && !(dx % 2)) {
        eligible++;
        const k = eligible <= 2000 ? eligible - 1 : int(eligible);
        if (k < 2000) mids[k] = [(p.y + q.y) / 2, (p.x + q.x) / 2];
      }
      if (p.o === q.o) continue;
      const b = muni(q);
      if (a.parent !== 65535 && a.parent === b.parent)
        target(
          d.munis[a.parent]!.name + (a === b ? "区内" : "区間"),
          dist,
          p,
          q,
        );
      if (a.pref !== b.pref) target("県境", dist, p, q);
    }
  }
  const normalize = (items: Audit["duplicateGroups"]) =>
    items
      .map((g) =>
        [
          g.latE6,
          g.lonE6,
          ...g.members
            .map((m) => [m.lg, m.machiazaId, m.oazaIdx, m.chomeNum].join("/"))
            .sort(),
        ].join(":"),
      )
      .sort();
  assert.deepEqual(normalize(duplicates), normalize(audit.duplicateGroups));
  assert.equal(duplicates.length, 18);
  assert.equal(mids.length, 2000);
  for (const v of mids) add("midpoint", "整数中点", v[0]!, v[1]!);
  const codes = [...audit.missing, ...audit.syntheticOnly].map((m) => m.lg);
  assert.equal(audit.missing.length, 66);
  assert.equal(audit.syntheticOnly.length, 6);
  assert.equal(new Set(codes).size, 72);
  const sampleLand = land();
  for (let i = 0; i < 1000; i++) {
    const code = codes[i % codes.length]!,
      p = sampleLand(code.slice(0, 5));
    add("missing", code, p.y * 1e6, p.x * 1e6);
  }
  assert.equal(targets.size, 41);
  for (const [name, arr] of targets)
    for (const v of arr) add("target", name, v.y, v.x, true);
  return { queries, counts, details, eligible, areas };
}
