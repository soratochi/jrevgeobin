import { PREF_NAMES, formatLgCode6 } from "../src/core/pref.js";
import fs from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { extract } from "../src/poc/abr-extract.js";
import { pool, grid } from "../src/poc/model.js";
import { land, source } from "../src/poc/land.js";
import { WX_LUT, METER_PER_SQRT_LUT } from "../src/core/distance-lut.js";
const read = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
const ref = read("../jgeobin/dist/SOURCES.json"),
  files = read("data/SOURCES.json").files;
assert.equal(files.length, 48);
for (const f of files) {
  const bytes = fs.readFileSync("data/raw/" + f.file);
  assert.equal(bytes.length, f.bytes);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), f.sha256);
  assert.equal(
    ref.files.find((r: { file: string }) => r.file === f.file).sha256,
    f.sha256,
  );
}
const { d, missing, stats } = extract({
  inputDir: "data/raw",
  allowlistPath: "../jgeobin/config/approved-collisions.json",
  dataDate: ref.dataDate,
});
const blocks = new Map<number, number>(),
  cells = new Map<number, number>(),
  coords = new Map<number, number>();
let pairs = 0,
  maxMultiplicity = 0;
for (const p of d.points) {
  const i = grid(p),
    b = i >> 8,
    k = p.y * 160000000 + p.x,
    n = coords.get(k) ?? 0;
  pairs += n;
  maxMultiplicity = Math.max(maxMultiplicity, n + 1);
  coords.set(k, n + 1);
  blocks.set(b, (blocks.get(b) ?? 0) + 1);
  cells.set(i, (cells.get(i) ?? 0) + 1);
}
const counts = Array.from(cells.values()).sort((a, b) => a - b),
  maxL1 = Math.max(...blocks.values());
const audit = {
  ...stats,
  points: d.points.length,
  parents: d.munis.filter((m) => m.flags === 1).length,
  missing: missing.length,
  pairs,
  maxMultiplicity,
  active: blocks.size,
  maxL1,
  headroom: 65535 - maxL1,
  maxL2: counts.at(-1),
  p99Nonempty: counts[Math.ceil(counts.length * 0.99) - 1],
  pool: pool(d).units.length,
};
console.log(audit);
fs.writeFileSync("data/points.json", JSON.stringify(d));
fs.writeFileSync("reports/a1.json", JSON.stringify(audit, null, 2));
const sample = land();
let md =
  "# NO_COORD 全国監査\n\n全スロット欠損 " +
  missing.length +
  " 自治体（うち集約対象なし " +
  missing.filter((a) => !a.total).length +
  "）。NO_COORD " +
  stats.noCoord +
  " 件（合成との重複 " +
  stats.syntheticMissing +
  " 件）。町字数は集約後スロット数。原因は位置 CSV の市区町村コード有無による分類。距離は " +
  source +
  " の最大外接矩形を持つポリゴン内の固定シード標本から他自治体の最寄り点までの定義距離。庁舎位置や区域間の最短距離ではない。\n\nGate 3 は ABR 単独・未確認表示を維持し、欠損地域での他自治体誤認を明示。位置参照情報による補完は別途照合後に判断。\n\n|コード|都道府県|自治体|町字数|要因|目安 km|\n|---|---|---|---:|---|---:|\n";
for (const a of missing) {
  const q = sample(a.lg.slice(0, 5)),
    y = Math.round(q.y * 1e6),
    x = Math.round(q.x * 1e6),
    b = Math.floor((y - 2e7) / 1e5);
  let best = Infinity;
  for (const p of d.points)
    best = Math.min(best, 512 * (p.y - y) ** 2 + WX_LUT[b]! * (p.x - x) ** 2);
  md +=
    [
      "",
      a.lg,
      a.pref,
      a.name,
      a.total,
      !a.total
        ? "集約対象町字なし"
        : a.hasPos
          ? "位置行あり・採用点なし"
          : "位置行なし",
      ((Math.sqrt(best) * METER_PER_SQRT_LUT[b]!) / 1000).toFixed(2),
      "",
    ].join("|") + "\n";
}
const covered = new Set(d.points.map((p) => d.towns[p.o]!.m));
const additional = d.munis.filter(
  (m, i) =>
    m.flags !== 1 &&
    !covered.has(i) &&
    !missing.some((a) => Number(a.lg.slice(0, 5)) === m.lg),
);
md +=
  "\n## 合成点の除外により追加で検索点がなくなる自治体\n\n上表とは別に " +
  additional.length +
  " 自治体では座標のあるスロットが合成点のみ。補完検討にはこれらも含める。\n\n" +
  additional
    .map((m) => "- " + formatLgCode6(m.lg) + " " + PREF_NAMES[m.pref] + m.name)
    .join("\n") +
  "\n";
fs.writeFileSync("reports/no-coord-66-audit.md", md);
