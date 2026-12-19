import fs from "node:fs";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { brotliCompressSync, constants } from "node:zlib";
import { build } from "../src/poc/build-temp-bin.js";
import { benchmark } from "../src/poc/benchmark.js";
import { source } from "../src/poc/land.js";
import type { Data } from "../src/poc/model.js";
const read = (p: string) => JSON.parse(fs.readFileSync(p, "utf8"));
const data: Data = read("data/points.json"),
  audit = read("reports/a1.json"),
  a5 = read("reports/a5.json");
const { bytes, entries } = build(data);
const compress = (v: Uint8Array) =>
  brotliCompressSync(v, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_LGWIN]: 22,
    },
  });
const br = compress(bytes);
fs.writeFileSync("data/jrev.bin", bytes);
fs.writeFileSync("data/jrev.bin.br", br);
const names =
  "STR_POOL.utf16 MUNI.nameSpan MUNI.lgCode5 MUNI.parentMuni MUNI.prefIdx MUNI.muniFlags OAZA.nameSpan OAZA.muniIdx OAZA.suffixType GRID.l1Dir GRID.l1MinLat GRID.l1MaxLat GRID.l1MinLon GRID.l1MaxLon GRID.l1PtBase GRID.l2LocalStart PT.localCoord PT.oazaIdx PT.chomeNum PT.machiazaId PT.ptFlags META.jsonUtf8".split(
    " ",
  );
const columns = entries.map(({ a, z, id }, i) => {
  const size = compress(bytes.subarray(a, a + z)).length;
  return { id, name: names[i]!, bytes: z, br: size, ratio: size / z };
});
const cold = (mode: string) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      ["--expose-gc", ".dev/scripts/cold.js", mode],
      { encoding: "utf8" },
    ),
  );
const normal = cold("default"),
  crc = cold("crc");
console.log(bytes.length, br.length, normal, crc);
const bench = benchmark(bytes, data);
const best = bench.caps.find((c) => c.cap === bench.best)!;
const cpu = os.cpus()[0]!.model,
  node = process.version;
const complete: [string, boolean][] = [
  [
    "両 API の完全一致 " + a5.queries + " 条件",
    a5.queries > 0 && a5.mismatches === 0,
  ],
  ["最密 L1 " + audit.maxL1 + " 点", audit.maxL1 < 65535],
  [
    "海上・格子外・重複の不正確定 " + a5.falseConfirmed + " 件",
    a5.falseConfirmed === 0,
  ],
  [
    "JGeoBin 正引き " + a5.cross.matched + " / " + a5.cross.total,
    a5.cross.failed === 0 && a5.cross.maxMeters <= 7.6,
  ],
  [
    "全国計測・凍結案",
    bench.prefectures === 47 &&
      columns.length === 22 &&
      normal.pointCount === audit.points &&
      bench.accuracy.every((a) => a.ranked > 0),
  ],
];
const pivots: [string, boolean, string][] = [
  ["距離式由来のオラクル不一致", a5.mismatches !== 0, "03 を再検証"],
  ["L1 が 65,535 点以上", audit.maxL1 >= 65535, "U32 または L1 縮小"],
  [
    "L2 が 2,000 点超かつ都市 p99 が 15 µs 超",
    audit.maxL2 > 2000 && bench.urban.p99 > 15,
    "L2 細分化",
  ],
  [
    "小数第7位以下あり（多数の閾値未指定につき全件警戒）",
    audit.longDecimals > 0,
    "丸めを明記",
  ],
  ["全国 Brotli が 3 MiB 超", br.length > 3 * 2 ** 20, "ID の差分符号化"],
  [
    "正引き未説明・座標差超過（追加検査）",
    !complete[3]![1],
    "表記と集約を再照合",
  ],
];
const warning = pivots.some((p) => p[1]) || complete.some((p) => !p[1]);
const coverage = new Set(data.points.map((p) => data.towns[p.o]!.m));
const missingAfterFilter = data.munis.filter(
  (m, i) => m.flags !== 1 && !coverage.has(i),
).length;
const metrics = {
  missingAfterFilter,
  cpu,
  node,
  date: data.date,
  munis: data.munis.length,
  towns: data.towns.length,
  audit,
  a5,
  bytes: bytes.length,
  br: br.length,
  quality: 11,
  lgwin: 22,
  columns,
  normal,
  crc,
  source,
  bench,
  complete,
  pivots,
};
fs.writeFileSync(
  "reports/phase-a-metrics.json",
  JSON.stringify(metrics, null, 2),
);
const f = (x: number) => x.toFixed(3),
  pct = (x: number) => f(x * 100) + "%";
const table = (head: string, rows: unknown[][]) =>
  [
    head,
    head
      .split("|")
      .map(() => "---")
      .join("|"),
    ...rows.map((r) => r.join("|")),
  ].join("\n");
const line = (name: string, v: typeof best | typeof bench.sea) => [
  name,
  v.n,
  pct(v.fast),
  pct(v.step3),
  f(v.eligible),
  f(v.l1),
  f(v.l2),
  v.p50,
  v.p95,
  v.p99,
  f(v.avg),
  v.empty,
];
const h = bench.distances;
const md =
  [
    warning ? "# ⚠ Phase A 要再検証" : "# JRevGeoBin Phase A 全国実測",
    "基準日 " +
      data.date +
      "（同一 ZIP 48 本の JGeoBin SOURCES.json）。デジタル庁 ABR 町字・位置を加工。" +
      cpu +
      " / Node " +
      node +
      "。全国 " +
      audit.points +
      " 点、" +
      data.munis.length +
      " 自治体行（親市 " +
      audit.parents +
      "）、" +
      data.towns.length +
      " 大字。全国 " +
      bytes.length +
      " B → " +
      br.length +
      " B（" +
      f(br.length / 2 ** 20) +
      " MiB）。",
    "## 完了条件",
    table(
      "条件|判定",
      complete.map(([k, v]) => [k, v ? "合格" : "未達"]),
    ),
    "## Abort / Pivot",
    table(
      "条件|該当|該当時の対応",
      pivots.map(([k, v, t]) => [k, v ? "警告" : "なし", t]),
    ),
    "09 の表は 5 条件。6 行目は完了条件 4 から追加。性能は参考値。Phase F の目標と比較して平均 5 µs、p99 15 µs、heapUsed +1 MiB の超過は " +
      [
        best.avg > 5 ? "平均" : "",
        best.p99 > 15 ? "p99" : "",
        normal.heapUsed > 1048576 ? "heapUsed" : "",
      ]
        .filter(Boolean)
        .join("・")
        .concat(
          best.avg <= 5 && best.p99 <= 15 && normal.heapUsed <= 1048576
            ? "なし"
            : "（再計測とプロファイルを推奨）",
        ) +
      "。",
    "## 設計書の置換案",
    table("文書|反映内容", [
      ["00", "容量見積を全国実測 " + br.length + " B に更新"],
      ["01", "包含未確認、行政区 ward、外国でも矩形と半径で判定"],
      [
        "02",
        "合成 " +
          audit.synthetic +
          "、NO_COORD " +
          audit.noCoord +
          "、両者の共通分 " +
          audit.syntheticMissing +
          "。全欠損 " +
          audit.missing +
          " 自治体。小数第7位以降 " +
          audit.longDecimals +
          " 行、十進四捨五入。" +
          JSON.stringify(audit.srid),
      ],
      [
        "03",
        "260 バンド、整数二乗距離、K と曖昧幅の大きい方で枝刈り。格子外は直接 Step 3",
      ],
      [
        "04",
        "64 B + 22 × 16 B、表示名 " +
          audit.pool +
          " 単位、CRC 任意検証、全点検査",
      ],
      [
        "05",
        "ID は number、競合数 > K で candidatesTruncated。全競合から添字で降格",
      ],
      ["06", "両 API の全フィールド突合。200 km は空振りと沖合を別測定"],
      ["07", "L1 余裕 " + audit.headroom + " 点。U16 維持"],
      ["08", "gridSpecId 1、リング上限 " + bench.best + " を提案"],
    ]),
    "有効 L1 " +
      audit.active +
      "、最大 L2 " +
      audit.maxL2 +
      "、非空 L2 p99 " +
      audit.p99Nonempty +
      "。同一座標 " +
      audit.pairs +
      " ペア、最大 " +
      audit.maxMultiplicity +
      " 重。承認済み衝突 " +
      audit.collisions +
      " 件。合成点除外後に検索点を持たない自治体は親市を除いて " +
      missingAfterFilter +
      " 件。うち " +
      (missingAfterFilter - audit.missing) +
      " 件は合成点にのみ座標がある。[欠損監査](no-coord-66-audit.md)。",
    "## 東京・京都と合成データ",
    table("入力群|座標数（オプション展開前）", Object.entries(a5.counts)),
    "直上と摂動は 2 条件、他は 28 条件。近接は E6 平面で半径 10,000 以内、両軸差が偶数の全組。範囲外オプション " +
      a5.invalidOptions +
      " 呼出。ward " +
      a5.ward +
      "、京都市への降格 " +
      a5.parent +
      "。不一致 " +
      a5.mismatches +
      "。JGeoBin は自治体と ID を照合し主結果 " +
      a5.cross.primary +
      "、候補で追加一致 " +
      (a5.cross.matched - a5.cross.primary) +
      "、最大差 " +
      f(a5.cross.maxMeters) +
      " m。丁目なし併存区域は番地指定で正引き。",
    table("ステータス|条件数", Object.entries(a5.status)),
    "## 全国 Brotli q11 / lgwin 22",
    table(
      "列|実長 B|独立圧縮 B|圧縮後 / 元",
      columns
        .map((v) => [v.name, v.bytes, v.br, pct(v.ratio)])
        .concat([
          [
            "全体（整列とヘッダ含む）",
            bytes.length,
            br.length,
            pct(br.length / bytes.length),
          ],
        ]),
    ),
    "## 距離とレイテンシ",
    source +
      " の簡略自治体ポリゴン内で面積比を考慮した棄却抽出（seed 42）。" +
      bench.prefectures +
      " 都道府県、北海道・東北 " +
      bench.north +
      " 点。200 km 以内に候補のない " +
      Object.values(bench.beyond200).reduce((a, b) => a + b, 0) +
      " 点も分布に含めた。これらは集計時のみ半径無制限の BigInt 全走査で算出。内訳（自治体コード別） " +
      JSON.stringify(bench.beyond200) +
      "。山間部を含み標高による層別なし。最近傍距離 m は p50 " +
      f(h.p50) +
      "、p95 " +
      f(h.p95) +
      "、p99 " +
      f(h.p99) +
      "、最大 " +
      f(h.max) +
      "。",
    table(
      "系列|n|高速|Step 3|下界通過 L1|走査 L1|非空走査 L2|p50|p95|p99|平均 µs|空振り",
      [
        ...bench.caps.map((v) => line("10 km cap " + v.cap, v)),
        line("都市 10 km", bench.urban),
        line("遠洋 200 km", bench.sea),
        line("沖合 200 km", bench.coast),
      ],
    ),
    "lookupInto 単発 hrtime.bigint、各 1 万回ウォームアップ。L1 は Step 3 のみ、L2 は両経路、各件平均。遠洋は太平洋の半径内 0 件、沖合は関東東方で最寄り代表点から 10〜50 km。海岸線距離ではない。下界通過数と実走査数の差が早期打ち切り分。",
    "GRS80 Vincenty 比較は陸地先頭 2,000 点の量子化後座標と、定義半径内の全代表点。相対誤差は非零距離、順位は候補 2 件以上で首位の相違を集計。",
    table(
      "半径 m|ペア|最大相対誤差|首位不一致 / 対象|率",
      bench.accuracy.map((a) => [
        a.radius,
        a.pairs,
        pct(a.maxRelative),
        a.mismatch + " / " + a.ranked,
        pct(a.rate),
      ]),
    ),
    "## コールドスタート",
    table(
      "別プロセス|展開 ms|全点検査込み初期化 ms|GC後 heapUsed 差 B|ArrayBuffer 差 B",
      [
        ["既定", normal],
        ["CRC", crc],
      ].map(([k, v]) => [
        k,
        f(v.expand),
        f(v.load),
        v.heapUsed,
        v.arrayBuffers,
      ]),
    ),
    "## Phase B 凍結案",
    "測定内の平均最小を基準に cap " +
      bench.best +
      "。10 km での陸地標本ヒット率 " +
      pct(1 - best.empty / best.n) +
      "。10 km 既定、上限 200 km、K 既定 1・上限 16、曖昧幅 0〜50 km（既定 0）。L2 0.025°、L1 0.4°、E6、GRS80 LUT と 22 列を維持。行政区域の包含は未確認。欠損自治体と遠隔地の越境に注意し、補完データは別評価する。",
  ].join("\n\n") + "\n";
fs.writeFileSync("reports/phase-a-summary.md", md);
console.log(bench);
if (warning) process.exitCode = 1;
