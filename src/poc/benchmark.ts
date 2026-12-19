import { Search, type MutableReverseSummary } from "../core/search.js";
import { load } from "../core/loader.js";
import { band, distance2 } from "../core/distance.js";
import { WX_LUT, METER_PER_SQRT_LUT } from "../core/distance-lut.js";
import { vincenty } from "./vincenty.js";
import { land, random } from "./land.js";
import type { Data } from "./model.js";
type Q = { y: number; x: number };
const now = process.hrtime.bigint;
const wide = { maxDistanceMeters: 2e5 };
const out = {} as MutableReverseSummary;
function distribution(v: number[]) {
  v.sort((a, b) => a - b);
  const at = (p: number) => v[Math.ceil(v.length * p) - 1]!;
  return {
    n: v.length,
    p50: at(0.5),
    p95: at(0.95),
    p99: at(0.99),
    max: at(1),
    avg: v.reduce((a, b) => a + b, 0) / v.length,
  };
}
function bench(g: Search, qs: Q[], r = 10000) {
  const opts = { maxDistanceMeters: r },
    n = qs.length;
  for (let i = 0; i < 10000; i++) {
    const q = qs[i % n]!;
    g.lookupInto(q.y, q.x, out, opts);
  }
  const times: number[] = [];
  let empty = 0;
  Object.assign(g.stats, { fallback: 0, blocks: 0, cells: 0, eligible: 0 });
  for (const q of qs) {
    const t = now();
    g.lookupInto(q.y, q.x, out, opts);
    times.push(Number(now() - t) / 1e3);
    if (out.status === "out_of_range") empty++;
  }
  return {
    ...distribution(times),
    empty,
    fast: 1 - g.stats.fallback / n,
    step3: g.stats.fallback / n,
    l1: g.stats.blocks / n,
    l2: g.stats.cells / n,
    eligible: g.stats.eligible / n,
  };
}
function compare(d: Data, qs: Q[], radius: number) {
  const ys = Int32Array.from(d.points, (p) => p.y),
    xs = Int32Array.from(d.points, (p) => p.x);
  let pairs = 0,
    maxRelative = 0,
    mismatch = 0,
    ranked = 0;
  for (const q of qs) {
    const y = Math.round(q.y * 1e6),
      x = Math.round(q.x * 1e6),
      b = band(y),
      w = WX_LUT[b]!,
      km = METER_PER_SQRT_LUT[b]!,
      limit = Math.floor((radius / km) ** 2);
    let best = Infinity,
      trueBest = Infinity,
      defIdx = -1,
      trueIdx = -1,
      hits = 0;
    for (let i = 0; i < ys.length; i++) {
      const dy = ys[i]! - y,
        dx = xs[i]! - x;
      if (Math.abs(dy) > 2e6 || Math.abs(dx) > 3e6) continue;
      const ds = distance2(dy, dx, w);
      if (ds > limit) continue;
      const meters = Math.sqrt(ds) * km,
        truth = vincenty(y / 1e6, x / 1e6, ys[i]! / 1e6, xs[i]! / 1e6);
      if (truth) {
        pairs++;
        maxRelative = Math.max(maxRelative, Math.abs(meters / truth - 1));
      }
      if (ds < best) {
        best = ds;
        defIdx = i;
      }
      if (truth < trueBest) {
        trueBest = truth;
        trueIdx = i;
      }
      hits++;
    }
    if (hits >= 2) {
      ranked++;
      if (defIdx !== trueIdx) mismatch++;
    }
  }
  return {
    radius,
    n: qs.length,
    pairs,
    maxRelative,
    ranked,
    mismatch,
    rate: mismatch / ranked,
  };
}
export function benchmark(bytes: Uint8Array, d: Data) {
  const db = load(bytes),
    g = new Search(db),
    sample = land(),
    rnd = random(135);
  const qs = Array.from({ length: 100000 }, () => sample());
  const prefectures = new Set(qs.map((q) => q.c.slice(0, 2))).size;
  const north = qs.filter((q) => Number(q.c.slice(0, 2)) <= 7).length;
  const beyond200: Record<string, number> = {};
  const distances = qs.map((q) => {
    const v = g.lookup(q.y, q.x, wide).candidates[0];
    if (!v) {
      beyond200[q.c] = (beyond200[q.c] ?? 0) + 1;
      const y = Math.round(q.y * 1e6),
        x = Math.round(q.x * 1e6),
        b = band(y),
        w = WX_LUT[b]!;
      // Outside the public radius, the squared value may exceed MAX_SAFE_INTEGER.
      // Use the latitude lower bound only to reject points strictly beyond the
      // best exact distance. 512 is a power of two and dy^2 fits the mantissa.
      let best = 1n << 62n,
        upper = Infinity;
      for (const p of d.points) {
        const dy = p.y - y;
        if (512 * dy * dy > upper) continue;
        const ds = 512n * BigInt(dy) ** 2n + BigInt(w) * BigInt(p.x - x) ** 2n;
        if (ds < best) {
          best = ds;
          upper = Number(ds);
        }
      }
      const meters = Math.sqrt(Number(best)) * METER_PER_SQRT_LUT[b]!;
      if (meters <= 200000) throw Error("missed in-radius point");
      return meters;
    }
    return v.distanceMeters;
  });
  const caps = [3, 4, 5, 6].map((cap) => ({
    cap,
    ...bench(new Search(db, cap), qs),
  }));
  const best = caps.reduce((a, b) => (a.avg <= b.avg ? a : b)).cap;
  const target = new Search(db, best);
  const offshore: Q[] = [],
    ocean: Q[] = [];
  while (offshore.length < 100000) {
    const y = 35.9 + rnd() * 1.4,
      x = 140.9 + rnd() * 0.65;
    const m = g.lookup(y, x, wide).candidates[0]?.distanceMeters;
    if (m !== undefined && m >= 10000 && m <= 50000) offshore.push({ x, y });
  }
  while (ocean.length < 100000) {
    const y = 28 + rnd() * 5,
      x = 147 + rnd() * 5;
    if (g.lookupInto(y, x, out, wide).status === "out_of_range")
      ocean.push({ y, x });
  }
  const sea = bench(target, ocean, 2e5),
    coast = bench(target, offshore, 2e5);
  const urban = bench(
    target,
    Array.from({ length: 100000 }, (_, i) => ({
      y: (i % 2 ? 35.0 : 35.66) + rnd() * 0.04,
      x: (i % 2 ? 135.74 : 139.75) + rnd() * 0.04,
    })),
  );
  const accuracy = [10000, 200000].map((r) => compare(d, qs.slice(0, 2000), r));
  return {
    best,
    prefectures,
    north,
    beyond200,
    distances: distribution(distances),
    caps,
    sea,
    coast,
    urban,
    accuracy,
  };
}
