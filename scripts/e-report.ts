import { writeFileSync } from "node:fs";
import type { Metrics } from "./verify-phase-e.js";
function table(head: string[], rows: unknown[][]) {
  return [head, head.map(() => "---"), ...rows]
    .map((row) => "| " + row.join(" | ") + " |")
    .join("\n");
}
export function report(m: Metrics) {
  const { counts: c, cross: f, samples: s, env, ms } = m;
  const labels = [
    "一様",
    "代表点",
    "境界",
    "地域",
    "重複",
    "中点",
    "欠損",
    "追加",
  ];
  const section = (name: string) =>
    Object.entries(s.details[name]!)
      .map(([key, n]) => key + " " + n)
      .join("、");
  const lines = [
    "# Phase E 全国版の公開 API 検証",
    "**" +
      (m.pass ? "合格。Phase F へ移行可能。" : "不合格。Phase F 移行を保留。") +
      "** 不一致 " +
      c.mismatch +
      " 件、不正確定 " +
      c.falseConfirmed +
      " 件。判定単位は API 呼び出し。",
    "基準日 " +
      m.metadata.dataDate +
      "。47 都道府県、自治体 " +
      m.metadata.muniCount +
      " 行（親市 20）、大字 " +
      m.metadata.oazaCount +
      " 行、代表点 " +
      m.metadata.pointCount +
      " 点。manifest と固定 SHA-256、展開前後の復元一致、CRC、全辞書行、格子から復元した全点を照合した。",
    "## 全国全点走査",
    m.inputs +
      " 入力のうち、同じ E6 の再出現は " +
      (m.inputs - m.unique) +
      " 件。固有 " +
      m.unique +
      " 座標ごとに抽出順で " +
      m.metadata.pointCount +
      " 点を走査し、計 " +
      m.unique * m.metadata.pointCount +
      " 回の距離評価を実施。" +
      m.conditions +
      " 条件、公開 API 合計 " +
      m.calls +
      " 回。",
    "参照側は距離 LUT と住所ラベル関数を共有し、順位、半径、競合、降格、結果組み立てを別実装した。全候補の順序・全フィールドを厳密照合し、再利用した lookupInto 出力は lookup の候補以外とも比較。独立に区域確定、競合の単独確定、非一致時の残留を検査した。海上でも半径内の一意な点は nearest_unverified を許容する。区域包含は Phase F の評価対象。",
    table(
      ["経路", "呼び出し"],
      m.routes.map((key) => [key, c[key]]),
    ),
    table(
      ["参照 status", "条件"],
      ["nearest_unverified", "ambiguous", "out_of_range", "out_of_bounds"].map(
        (key) => [key, c[key] ?? 0],
      ),
    ),
    "## 入力とオプション",
    table(
      ["群", "入力", "条件"],
      m.groups.map((g, i) => [
        labels[i],
        s.counts[g],
        m.matrix.reduce((n, r) => n + r.groups[i]!, 0),
      ]),
    ),
    "一様乱数は北緯 18〜48°、東経 120〜156°。代表点は非復元で 5,556 点抽出し、直上と ±1 LSB の 8 方向を順に生成して 50,000 件で打ち切った。以下は都道府県コード別の入力数。",
    section("direct"),
    "境界別　" + section("grid"),
    "地域別　" + section("regions"),
    "同一座標 18 ペアの構成員を監査表と照合。E6 平面で距離 1〜10,000、両軸差が偶数の " +
      s.eligible +
      " ペアからリザーバサンプリングで 2,000 ペアを選択。追加群は両軸差 25,000 以下で異なる大字の近接ペアを各市の区内・区間と県境で各 5 組選び、中点を E6 に丸めた。",
    "全欠損 66、合成のみ 6 の各団体について補助ポリゴン内を標本化した。監査表順で先に全欠損を配分。コード別の入力数は次の通り。",
    section("missing"),
    "全入力に既定値と各半径を適用。群内通番でマージンと K を循環し、各群の先頭、四隅・外縁、重複、追加群は全 36 組を実行。表の条件は半径 m / マージン m / K。既定値は 10000 / 0 / 1。",
    table(
      ["条件", ...labels, "合計"],
      m.matrix.map(({ option: o, groups, total }) => [
        typeof o === "string"
          ? "既定"
          : [
              o.maxDistanceMeters,
              o.ambiguityMarginMeters,
              o.maxCandidates,
            ].join("/"),
        ...groups,
        total,
      ]),
    ),
    "## 競合と降格",
    "重複直上の ambiguous は " +
      c.duplicateAmbiguous +
      " 条件、中点のマージン 0 での競合は " +
      c.midpointExact +
      " 条件。格子外からの到達は " +
      c.outsideHit +
      " 条件。県境をまたぎ住所と団体コードがすべて null の none は " +
      c.crossPref +
      " 条件。",
    "第 2 候補がマージン内でも最大半径外のため一意となった条件は " +
      c.radiusClipped +
      " 件。",
    "実測最大競合数 " +
      m.maxTies +
      " 件。半径内の競合が 17 件超かつ K=16 は " +
      c.large +
      " 条件。そのうち上位 16 件に限ると共通階層が変わるものは " +
      c.hidden +
      " 条件。競合数 > K と candidatesTruncated の一致を検査した。",
    "表示枠外による降格の再現例（通番は 0 始まり。visible と common は順に表示内・全体の階層で 4 大字、3 同一自治体行、2 親市、1 県、0 県境越え）。",
    "~~~json\n" + JSON.stringify(m.examples.hidden, null, 2) + "\n~~~",
    "区内の異なる大字は ward、区をまたぐ同一市は親市の 6 桁コードと muni を返し、ward・oaza は null になることを照合した。件数は条件単位。",
    table(
      ["政令市", "親市コード", "ward", "親市 muni"],
      m.cities.map((v) => [v.name, v.lg, v.ward, v.city]),
    ),
    "## JGeoBin 公開 API による住所からの正引き",
    "全国 " +
      f.total +
      " 点で親市・区・接尾辞を含む住所を組み立て、0xFFFE は 1番地として検索。主結果の団体コードと数値 machiazaId の一致 " +
      f.primary +
      " 点、候補のみ一致 " +
      f.candidateOnly +
      " 点、未一致 " +
      f.failed +
      " 点。Vincenty 最大差 " +
      f.maxMeters.toFixed(6) +
      " m、7.6 m 超 " +
      f.over +
      " 点。" +
      (f.over
        ? "詳細は phase-e-forward.json を参照。"
        : "超過の原因調査対象なし。"),
    "## 再現条件",
    "npm run verify:e（ビルド時間を除く）。開始 " +
      m.started +
      "。Node " +
      env.node +
      "、" +
      env.os +
      " " +
      env.arch +
      "、" +
      env.cpu +
      "、論理 " +
      env.logical +
      "。シード " +
      m.seed +
      "、land は 42、PHASE_E_WORKERS=" +
      m.workers +
      "。入力生成後に固有座標の初出順で均等配分。",
    table(
      ["工程", "秒"],
      Object.entries(ms).map(([name, n]) => [name, (n / 1000).toFixed(3)]),
    ),
    table(["入力", "SHA-256"], Object.entries(m.hashes)),
    "詳細は [集計 JSON](phase-e-metrics.json)、[正引き](phase-e-forward.json)、[通常テスト](phase-e-test.log) を参照。",
  ];
  writeFileSync("reports/phase-e-summary.md", lines.join("\n\n") + "\n");
}
