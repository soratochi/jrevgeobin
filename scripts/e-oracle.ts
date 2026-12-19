import type { Data, Point } from "../src/builder/model.js";
import type { MutableReverseSummary, ReverseCandidate } from "../src/index.js";
import { WX_LUT, METER_PER_SQRT_LUT } from "../src/core/distance-lut.js";
import { formatLgCode6, PREF_NAMES } from "../src/core/pref.js";
import { formatChomeLabel } from "../src/core/chome-parser.js";
import type { Q } from "./e-samples.js";

// Extraction order only. Cache one complete scan and the ranked prefix.
// All ties (including invisible ones) are re-evaluated against the final best.
export function reference(data: Data) {
  const { points, towns, munis } = data;
  const ys = Int32Array.from(points, (p) => p.y),
    xs = Int32Array.from(points, (p) => p.x);
  const hits = new Uint32Array(points.length),
    ds = new Float64Array(points.length);
  const muni = (p: Point) => munis[towns[p.o]!.m]!;
  const city = (p: Point) => munis[muni(p).parent] ?? muni(p);
  function order(i: number, j: number) {
    const a = points[i]!,
      b = points[j]!;
    return (
      ds[i]! - ds[j]! ||
      muni(a).lg - muni(b).lg ||
      a.id - b.id ||
      a.o - b.o ||
      a.c - b.c ||
      i - j
    );
  }
  return function scan({ y, x }: Q) {
    const band = Math.max(0, Math.min(259, Math.floor((y - 20e6) / 1e5)));
    const w = WX_LUT[band]!,
      scale = METER_PER_SQRT_LUT[band]!;
    const box =
      512 * Math.max(0, 20e6 - y, y - 46e6) ** 2 +
      w * Math.max(0, 122e6 - x, x - 154e6) ** 2;
    const max = Math.floor((200000 / scale) ** 2),
      top: number[] = [];
    let n = 0;
    for (let i = 0; i < ys.length; i++) {
      const d = 512 * (ys[i]! - y) ** 2 + w * (xs[i]! - x) ** 2;
      if (d > max) continue;
      hits[n++] = i;
      ds[i] = d;
      if (top.length === 16 && order(i, top[15]!) >= 0) continue;
      let j = top.length;
      while (j && order(i, top[j - 1]!) < 0) j--;
      top.splice(j, 0, i);
      if (top.length > 16) top.pop();
    }
    const ranked = top.map((i): ReverseCandidate => {
      const p = points[i]!,
        t = towns[p.o]!,
        m = muni(p),
        c = city(p);
      return {
        matchLevel: p.c < 65534 ? "chome" : "oaza",
        pref: PREF_NAMES[m.pref]!,
        muni: c.name,
        ward: m === c ? null : m.name,
        oaza: t.name,
        chome: p.c < 65534 ? formatChomeLabel(t.s, p.c) : null,
        lgCode: formatLgCode6(m.lg),
        machiazaId: p.id,
        repLat: p.y / 1e6,
        repLon: p.x / 1e6,
        distanceMeters: Math.sqrt(ds[i]!) * scale,
      };
    });
    const first = points[top[0]!]!;
    function level(i: number) {
      const p = points[i]!;
      return p.o === first.o
        ? 4
        : muni(p) === muni(first)
          ? 3
          : city(p) === city(first)
            ? 2
            : muni(p).pref === muni(first).pref
              ? 1
              : 0;
    }
    return function evaluate({
      maxDistanceMeters: r = 10000,
      ambiguityMarginMeters: a = 0,
      maxCandidates: k = 1,
    } = {}) {
      const limit = Math.floor((r / scale) ** 2);
      const summary: MutableReverseSummary = {
        status: box > limit ? "out_of_bounds" : "out_of_range",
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
      const candidates = ranked
        .slice(0, k)
        .filter((_, j) => ds[top[j]!]! <= limit);
      let count = 0,
        common = 5,
        visible = 5,
        parent = "";
      if (candidates.length) {
        const best = candidates[0]!,
          c = city(first);
        if (c !== muni(first)) parent = formatLgCode6(c.lg);
        const tied = (i: number) =>
          ds[i]! <= limit &&
          (a === 0
            ? ds[i] === ds[top[0]!]
            : Math.sqrt(ds[i]!) * scale - best.distanceMeters <= a);
        if (top.length > 1 && tied(top[1]!)) {
          for (let j = 0; j < n; j++) {
            const i = hits[j]!;
            if (tied(i)) {
              count++;
              if (common) common = Math.min(common, level(i));
            }
          }
          for (const i of top.slice(0, k))
            if (tied(i)) visible = Math.min(visible, level(i));
          summary.status = "ambiguous";
          summary.ambiguous = true;
          summary.candidatesTruncated = count > k;
          if (common >= 1) {
            summary.matchLevel = "pref";
            summary.pref = best.pref;
          }
          if (common >= 2) {
            summary.matchLevel = "muni";
            summary.muni = c.name;
            summary.lgCode = formatLgCode6(c.lg);
          }
          if (common >= 3 && parent) {
            summary.matchLevel = "ward";
            summary.ward = best.ward;
            summary.lgCode = best.lgCode;
          }
          if (common === 4) {
            summary.matchLevel = "oaza";
            summary.oaza = best.oaza;
          }
        } else {
          count = 1;
          Object.assign(summary, best);
          summary.status = "nearest_unverified";
        }
      }
      // The second point would tie if the maximum radius were ignored.
      const clipped =
        count === 1 &&
        top.length > 1 &&
        ds[top[1]!]! > limit &&
        ranked[1]!.distanceMeters - ranked[0]!.distanceMeters <= a;
      return { summary, candidates, count, common, visible, parent, clipped };
    };
  };
}
