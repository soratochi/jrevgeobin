import { parentPort, workerData } from "node:worker_threads";
import { isDeepStrictEqual as same } from "node:util";
import { brotliDecompressSync } from "node:zlib";
import { readFileSync } from "node:fs";
import {
  createReverseGeocoder,
  type MutableReverseSummary as Summary,
} from "../src/index.js";
import { options, type Q } from "./e-samples.js";
import { reference } from "./e-oracle.js";
export type Batch = {
  counts: Record<string, number>;
  examples: Record<string, { n: number }>;
  failures: unknown[];
  maxTies: number;
};
const stats: Batch = { counts: {}, examples: {}, failures: [], maxTies: 0 };
function inc(key: string) {
  stats.counts[key] = (stats.counts[key] ?? 0) + 1;
}
const scan = reference(JSON.parse(readFileSync("data/points.json", "utf8")));
const apis = [
  readFileSync("data/phase-c/jrev.bin"),
  brotliDecompressSync(readFileSync("data/phase-c/jrev.bin.br")),
].map((bytes, i) => ({
  name: i ? "br" : "raw",
  api: createReverseGeocoder(bytes, { verifyChecksum: true }),
  out: {} as Summary,
}));
const all = [...options.keys(), 36];
for (const batch of workerData as Q[][]) {
  const evaluate = scan(batch[0]!);
  inc("scans");
  for (const q of batch) {
    const p = q.phase;
    for (const id of q.full
      ? all
      : [36, p, 12 + ((p + 4) % 12), 24 + ((p + 8) % 12)]) {
      const opt = options[id],
        k = opt?.maxCandidates ?? 1;
      const { summary, candidates, count, common, visible, parent, clipped } =
        evaluate(opt);
      const expected = { ...summary, candidates };
      inc("conditions");
      inc(q.group + "/" + id);
      inc("option/" + id);
      inc(summary.status);
      stats.maxTies = Math.max(count, stats.maxTies);
      function mark(key: string) {
        inc(key);
        const example = {
          ...q,
          opt: opt ?? "default",
          count,
          common,
          visible,
          summary,
        };
        if (!stats.examples[key] || stats.examples[key]!.n > q.n)
          stats.examples[key] = example;
      }
      if (clipped) mark("radiusClipped");
      if (count > 1) {
        if (parent && common === 2) mark("city/" + parent);
        if (parent && common === 3) mark("ward/" + parent);
        if (common === 0) mark("crossPref");
        if (count > 17 && k === 16) {
          mark("large");
          if (visible > common) mark("hidden");
        }
        if (q.group === "duplicate") inc("duplicateAmbiguous");
        if (q.group === "midpoint" && !opt?.ambiguityMarginMeters)
          inc("midpointExact");
      }
      if ((q.y < 20e6 || q.y > 46e6 || q.x < 122e6 || q.x > 154e6) && count)
        mark("outsideHit");
      function check(route: string, actual: Summary, match: boolean) {
        inc(route);
        const wrong =
          actual.areaConfirmed !== false ||
          actual.containment !== "unverified" ||
          actual.status === "confirmed_area" ||
          ((count > 1 || q.group === "duplicate") &&
            (!actual.ambiguous ||
              actual.status !== "ambiguous" ||
              [
                actual.chome,
                actual.machiazaId,
                actual.repLat,
                actual.repLon,
                actual.distanceMeters,
              ].some((v) => v !== null))) ||
          ((!count || common === 0) &&
            (actual.matchLevel !== "none" ||
              [
                actual.pref,
                actual.muni,
                actual.ward,
                actual.oaza,
                actual.chome,
                actual.lgCode,
                actual.machiazaId,
                actual.repLat,
                actual.repLon,
                actual.distanceMeters,
              ].some((v) => v !== null))) ||
          (!count &&
            (actual.ambiguous ||
              !["out_of_bounds", "out_of_range"].includes(actual.status))) ||
          (common === 2 &&
            (actual.lgCode !== parent ||
              actual.ward !== null ||
              actual.oaza !== null));
        if (!match) inc("mismatch");
        if (wrong) inc("falseConfirmed");
        if ((wrong || !match) && stats.failures.length < 10)
          stats.failures.push(
            structuredClone({
              q,
              opt: opt ?? "default",
              route,
              count,
              wrong,
              expected,
              actual,
            }),
          );
      }
      for (const { api, name, out } of apis) {
        const y = q.y / 1e6,
          x = q.x / 1e6;
        const r = api.lookup(y, x, opt);
        check(name + "/lookup", r, same(r, expected));
        const { candidates: _, ...rest } = r;
        const result = api.lookupInto(y, x, out, opt);
        check(
          name + "/lookupInto",
          out,
          result === out && same(out, summary) && same(out, rest),
        );
      }
    }
  }
}
parentPort!.postMessage(stats);
