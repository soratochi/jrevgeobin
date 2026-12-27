import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { load } from "../src/core/loader.js";
import { band, distance2 } from "../src/core/distance.js";
import { METER_PER_SQRT_LUT, WX_LUT } from "../src/core/distance-lut.js";
import { random } from "../src/poc/land.js";
import { vincenty } from "../src/poc/vincenty.js";

const SEED = 20261212;
const SAMPLE_SIZE = 2000;
const RADII = [10000, 200000] as const;

const args = process.argv.slice(2);
const writeReport = args.includes("--write");
const positional = args.filter((a) => !a.startsWith("--"));
const binPath = positional[0] ?? "dist/jrevgeobin-jp-town.bin";

const raw = fs.readFileSync(binPath);
const sha256 = createHash("sha256").update(raw).digest("hex");
const db = load(raw, { verifyChecksum: true });
const c = db.c;
const pointCount = c.coord.length;
const ys = new Int32Array(pointCount);
const xs = new Int32Array(pointCount);
let idx = 0;
for (let l = 0; l < 5200; l++) {
  const j = c.dir[l]!;
  if (j < 0) continue;
  const br = Math.floor(l / 80) * 16;
  const bc = (l % 80) * 16;
  const base = c.base[j]!;
  const end = c.base[j + 1]!;
  for (let k = 0; k < 256; k++) {
    const lo = base + c.start[j * 256 + k]!;
    const hi = k === 255 ? end : base + c.start[j * 256 + k + 1]!;
    const y0 = 2e7 + (br + (k >> 4)) * 25000;
    const x0 = 122e6 + (bc + (k & 15)) * 25000;
    for (let i = lo; i < hi; i++) {
      const packed = c.coord[i]!;
      ys[idx] = y0 + (packed >>> 16);
      xs[idx] = x0 + (packed & 65535);
      idx++;
    }
  }
}
if (idx !== pointCount) throw Error(`point count mismatch: ${idx} !== ${pointCount}`);

const rand = random(SEED);
const order = Uint32Array.from({ length: pointCount }, (_, i) => i);
const sampleSize = Math.min(SAMPLE_SIZE, pointCount);
for (let i = 0; i < sampleSize; i++) {
  const j = i + Math.floor(rand() * (pointCount - i));
  const tmp = order[i]!;
  order[i] = order[j]!;
  order[j] = tmp;
}
const sample = Array.from(order.subarray(0, sampleSize));

interface WorstPair {
  qLat: number;
  qLon: number;
  pLat: number;
  pLon: number;
  meters: number;
  truth: number;
  rel: number;
}

interface RadiusResult {
  radius: number;
  n: number;
  pairs: number;
  maxRelative: number;
  ranked: number;
  mismatch: number;
  worstPair: WorstPair | null;
}

function compare(radius: number): RadiusResult {
  let pairs = 0;
  let maxRelative = 0;
  let mismatch = 0;
  let ranked = 0;
  let worstPair: WorstPair | null = null;
  for (const qi of sample) {
    const y = ys[qi]!;
    const x = xs[qi]!;
    const b = band(y);
    const w = WX_LUT[b]!;
    const km = METER_PER_SQRT_LUT[b]!;
    const limit = Math.floor((radius / km) ** 2);
    let best = Infinity;
    let trueBest = Infinity;
    let defIdx = -1;
    let trueIdx = -1;
    let hits = 0;
    for (let i = 0; i < pointCount; i++) {
      const dy = ys[i]! - y;
      const dx = xs[i]! - x;
      if (Math.abs(dy) > 2e6 || Math.abs(dx) > 3e6) continue;
      const ds = distance2(dy, dx, w);
      if (ds > limit) continue;
      const meters = Math.sqrt(ds) * km;
      const truth = vincenty(y / 1e6, x / 1e6, ys[i]! / 1e6, xs[i]! / 1e6);
      if (truth > 0) {
        pairs++;
        const rel = Math.abs(meters / truth - 1);
        if (rel > maxRelative) {
          maxRelative = rel;
          worstPair = {
            qLat: y / 1e6,
            qLon: x / 1e6,
            pLat: ys[i]! / 1e6,
            pLon: xs[i]! / 1e6,
            meters,
            truth,
            rel,
          };
        }
      }
      if (ds > 0) {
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
    }
    if (hits >= 2) {
      ranked++;
      if (defIdx !== trueIdx) mismatch++;
    }
  }
  return { radius, n: sample.length, pairs, maxRelative, ranked, mismatch, worstPair };
}

const results = RADII.map(compare);
const pct = (v: number) => `${(v * 100).toFixed(3)}%`;
const binBase = path.basename(binPath);

console.log(
  JSON.stringify(
    {
      file: binBase,
      sha256,
      dataDate: db.metadata.dataDate,
      pointCount,
      seed: SEED,
      sampleSize,
      results,
    },
    null,
    2,
  ),
);

if (writeReport) {
  const phaseARef: Record<number, string> = {
    10000: "0.174%",
    200000: "0.687%",
  };
  const lines = [
    "# Vincenty 距離との最大相対誤差（公開バイナリ代表点サンプル再検証）",
    "",
    "本記録は公開辞書バイナリの代表点サンプル 2,000 点（seed 20261212）から再計算した結果であり、README 記載値の根拠です。Phase A（陸地ポリゴン一様抽出）での参考値（`10 km: 0.174%`、`200 km: 0.687%`、Phase A 出力未同梱）も参考比較として併記します。",
    "",
    "## 条件",
    "",
    "| 項目 | 値 |",
    "| --- | --- |",
    `| 対象ファイル | \`${binBase}\` |`,
    `| SHA-256 | \`${sha256}\` |`,
    `| 基準日 (dataDate) | \`${db.metadata.dataDate}\` |`,
    `| 収録点数 | ${pointCount.toLocaleString("en-US")} |`,
    `| 抽出方法 | \`src/poc/land.ts\` の \`random(${SEED})\` による Fisher-Yates 非復元抽出 |`,
    `| サンプル点数 | ${sampleSize.toLocaleString("en-US")} |`,
    `| 距離比較対象 | 半径内・軸フィルタ内（\`|dy| <= 2,000,000\` かつ \`|dx| <= 3,000,000\`）・非零距離の全ペア（\`src/poc/vincenty.ts\` 使用） |`,
    `| 順位不一致 | 自身（\`ds === 0\`）を除き、半径内 2 点以上のクエリで定義距離と Vincenty 距離の最寄り点が異なる件数 |`,
    "",
    "## 結果",
    "",
    "| 半径 | 評価ペア数 | 最大相対誤差 | Phase A（陸地ポリゴン一様抽出）での参考値 | 対象クエリ数 | 順位不一致 |",
    "| ---: | ---: | ---: | ---: | ---: | ---: |",
    ...results.map(
      (r) =>
        `| ${r.radius.toLocaleString("en-US")} m | ${r.pairs.toLocaleString("en-US")} | ${pct(r.maxRelative)} | ${phaseARef[r.radius] ?? "—"} | ${r.ranked.toLocaleString("en-US")} | ${r.mismatch.toLocaleString("en-US")} |`,
    ),
    "",
    "## 最大相対誤差ペア",
    "",
    ...results.flatMap((r) => {
      const wp = r.worstPair;
      if (!wp) return [];
      return [
        `### 半径 ${r.radius.toLocaleString("en-US")} m`,
        "",
        `- クエリ代表点: (${wp.qLat.toFixed(6)}, ${wp.qLon.toFixed(6)})`,
        `- 対象代表点: (${wp.pLat.toFixed(6)}, ${wp.pLon.toFixed(6)})`,
        `- 定義距離: ${wp.meters.toFixed(6)} m`,
        `- Vincenty 距離: ${wp.truth.toFixed(6)} m`,
        `- 相対誤差: \`${wp.rel.toFixed(12)}\`（${pct(wp.rel)}）`,
        "",
      ];
    }),
    "## Phase A（陸地ポリゴン一様抽出）での参考値との比較",
    "",
    ...results.map((r) => {
      const ref = phaseARef[r.radius];
      const measured = pct(r.maxRelative);
      const exactPct = `${(r.maxRelative * 100).toFixed(6)}%`;
      if (!ref) return `- ${r.radius / 1000} km: 本検証 \`${measured}\`（\`${exactPct}\`）`;
      const diff = Number((r.maxRelative * 100).toFixed(3)) - Number.parseFloat(ref);
      const sign = diff >= 0 ? "+" : "";
      return `- ${r.radius / 1000} km: 本検証 \`${measured}\`（\`${exactPct}\`） vs Phase A 参考値 \`${ref}\`（差 \`${sign}${diff.toFixed(3)}\` ポイント）`;
    }),
    "- README には再現可能な本検証の値（公開バイナリ収録の代表点サンプル 2,000 点、seed 20261212）を採用している。差異は、Phase A の参考値が陸地ポリゴン一様抽出標本（2,000 点）に基づくのに対し、本検証が公開バイナリ収録の町字代表点サンプル（2,000 点）に基づくことに起因し得る。いずれも保証上限ではない。",
    "",
    "## 再現手順",
    "",
    "```sh",
    "npm run build:dev",
    "node .dev/scripts/verify-vincenty.js dist/jrevgeobin-jp-town.bin --write",
    "```",
    "",
  ];
  fs.mkdirSync("reports", { recursive: true });
  fs.writeFileSync("reports/vincenty-error-summary.md", lines.join("\n"));
}
