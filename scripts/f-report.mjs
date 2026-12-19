import { writeFileSync } from "node:fs";
const num = (n) => n.toLocaleString("en-US");
const dec = (n) => n.toFixed(3);
const pct = (n) => (n == null ? "—" : (100 * n).toFixed(2) + "%");
const mib = (n) => dec(n / 1048576);
function table(head, rows) {
  return [head, head.map(() => "---"), ...rows]
    .map((row) => "| " + row.join(" | ") + " |")
    .join("\n");
}
function med(a) {
  return a.slice().sort((a, b) => a - b)[2];
}
function plot(rows, margins) {
  const land = rows.land;
  const pts = margins.map((m) => [
    70 + land[m].holdRate * 2000,
    320 - land[m].recall * 1250,
  ]);
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 660 400" width="660" height="400" role="img" aria-label="陸上の保留率と越境捕捉率"><rect width="660" height="400" fill="#fbfcff"/><g font-family="sans-serif" font-size="14" fill="#163752">',
  ];
  for (let i = 0; i <= 5; i++) {
    const x = 70 + i * 100,
      y = 320 - i * 62.5;
    svg.push(
      `<path stroke="#d0deea" d="M${x} 70V320"/><text x="${x}" y="345" text-anchor="middle">${5 * i}%</text>`,
    );
    if (i <= 4)
      svg.push(
        `<path stroke="#d0deea" d="M70 ${y}H570"/><text x="58" y="${y + 5}" text-anchor="end">${i * 5}%</text>`,
      );
  }
  svg.push(
    '<text x="22" y="35" font-weight="bold">越境捕捉率（Recall）</text><text x="320" y="382" text-anchor="middle">保留率（ambiguous）</text>',
    `<polyline fill="none" stroke="#056c7f" stroke-width="3" points="${pts.map((p) => p.join(",")).join(" ")}"/>`,
  );
  pts.forEach(([x, y], i) =>
    svg.push(
      `<circle cx="${x}" cy="${y}" r="6" fill="#056c7f"/><text x="${x + 10}" y="${y - 10}" font-weight="bold">${margins[i]} m</text>`,
    ),
  );
  return svg.join("") + "</g></svg>";
}
export function report(m) {
  const {
    env: e,
    speed: s,
    checks,
    cold,
    capacity: b,
    memory: h,
    geo: { rows: r, margins, info },
    runtimes: rt,
  } = m;
  const MiB = 1048576;
  const verdict = (k) => (checks[k] ? "合格" : "未達");
  const regular = [s.mix, s.dense, s.forward, s.into];
  const line = (label, t) => [
    label,
    num(t.n),
    ...["mean", "p50", "p95", "p99"].map((k) => dec(t[k])),
    num(Math.round(t.perSecond)),
  ];
  const memoryRow = (name, row) => [
    name,
    ...["arrayBuffers", "heapUsed", "rss"].map((k) => num(row[k])),
  ];
  const names = {
    urban: "都市",
    suburb: "郊外",
    mountain: "山間・広域",
    border50: "境界 50 m",
    border200: "境界 200 m",
    border500: "境界 500 m",
    land: "陸上計",
    landMissing: "うち欠損 72",
    landCovered: "うちその他",
    missing: "別枠 全欠損 66",
    syntheticOnly: "別枠 合成のみ 6",
    missing72: "別枠 72 計",
  };
  const geoRows = Object.entries(names).map(([key, name]) => {
    const v = r[key][0];
    return [
      name,
      num(v.n),
      pct(v.pref / v.n),
      pct(v.local / v.n),
      num(v.wrong),
      num(v.noHit),
      pct(r[key][100].recall),
      pct(r[key][100].holdRate),
    ];
  });
  const curve = margins.map((a) => {
    const v = r.land[a];
    return [
      a,
      num(v.caught),
      pct(v.recall),
      num(v.held),
      pct(v.holdRate),
      num(v.wrongSingle),
      num(v.correctSingle),
      pct(r.all[a].holdRate),
    ];
  });
  writeFileSync("reports/phase-f-tradeoff.svg", plot(r, margins));
  const lines = [
    "# JRevGeoBin 1.0 公開 API ベンチマーク",
    "**" +
      (Object.values(checks).every(Boolean)
        ? "受入 5 項目と追加の p99 条件に合格。"
        : "未達項目あり。") +
      "** 全国人口混合の lookup は平均 " +
      dec(s.mix.mean) +
      " µs、p99 " +
      dec(s.mix.p99) +
      " µs、毎秒 " +
      num(Math.round(s.mix.perSecond)) +
      " 件。市区町村境 50 m 以内では第 1 候補の市区町村・行政区一致率が " +
      pct(r.border50[0].local / r.border50[0].n) +
      "。区域の確定には利用できない。",
    "## 1. 対象と判定",
    e.utc +
      " / " +
      e.os +
      " " +
      e.arch +
      " / " +
      e.cpu +
      "（論理 " +
      e.threads +
      "）/ RAM " +
      dec(e.ram / 2 ** 30) +
      " GiB / Node.js " +
      e.node +
      " / zlib " +
      e.zlib +
      "。基準日 " +
      m.metadata.dataDate +
      "、47 都道府県、自治体 1,912、大字 132,427、代表点 183,387。Phase C の成果物と Phase E 入力の SHA-256、展開後の全バイト、公開 API の CRC とメタデータを照合。",
    table(
      ["基準", "閾値", "実測", "判定"],
      [
        ["Brotli q11", "≤ 3 MiB", mib(b.br) + " MiB", verdict("brotli")],
        ["展開後", "≤ 10 MiB", mib(b.raw) + " MiB", verdict("binary")],
        [
          "単発平均の最大",
          "≤ 5 µs",
          dec(Math.max(...regular.map((t) => t.mean))) + " µs",
          verdict("mean"),
        ],
        [
          "連続処理の最小",
          "≥ 200,000 件/秒",
          num(Math.round(Math.min(...regular.map((t) => t.perSecond)))) +
            " 件/秒",
          verdict("throughput"),
        ],
        [
          "ロード heapUsed",
          "≤ +1 MiB",
          mib(h.delta.heapUsed) + " MiB",
          verdict("heap"),
        ],
        [
          "追加 p99 の最大",
          "≤ 15 µs",
          dec(Math.max(...regular.map((t) => t.p99))) + " µs",
          verdict("p99"),
        ],
      ],
    ),
    "速度は既定 10 km の 4 行すべてに閾値を適用。200 km と他ランタイムは別集計。Phase E の全点走査との一致は検索仕様の検証で、以下の区域一致率とは独立している。",
    "## 2. 容量",
    table(
      ["形式", "バイト", "MiB"],
      [
        ["jrev.bin", b.raw],
        ["jrev.bin.br q11", b.br],
        ["gzip -9 参考", b.gzip],
      ].map(([k, n]) => [k, num(n), mib(n)]),
    ),
    table(
      ["セクション", "ID", "要素数", "バイト", "構成比"],
      [
        ...b.sections.map((v) => [
          v.key,
          v.id,
          num(v.count),
          num(v.bytes),
          pct(v.bytes / b.raw),
        ]),
        ["ヘッダとディレクトリ", "—", "—", b.header, pct(b.header / b.raw)],
        ["整列余白", "—", "—", b.padding, pct(b.padding / b.raw)],
      ],
    ),
    "## 3. コールドスタート",
    "CRC ごとに独立した Node.js プロセス 5 回の中央値（ms）。モジュール読込・ファイル I/O 後から計時し、展開、createReverseGeocoder、東京駅付近の初回 lookup までを通算。各工程と総時間の中央値は別々に算出した。",
    table(
      ["CRC", "Brotli 展開", "初期化", "初回検索", "Total Cold Start"],
      ["off", "on"].map((k) => [
        k,
        ...["expand", "init", "lookup", "total"].map((field) =>
          dec(med(cold[k].map((t) => t[field]))),
        ),
      ]),
    ),
    "## 4. 検索性能",
    "各 10 万件。先頭 1 万件でウォームアップ後、hrtime.bigint で単発計測（タイマー負荷込み、順位は切り上げ）。連続処理は別途 5 周の件/秒中央値。200 km 内訳の単発値は元の系列から抽出し、連続処理は内訳ごとに再走した。",
    table(
      ["公開 API・入力", "件数", "平均 µs", "p50", "p95", "p99", "件/秒"],
      [
        line("人口混合 lookup", s.mix),
        line("過密 lookup", s.dense),
        line("沖合 200 km", s.offshore),
        line("同 ヒット", s.offshore.hit),
        line("同 空振り", s.offshore.miss),
        line("正引き座標 lookup", s.forward),
        line("同 lookupInto", s.into),
      ],
    ),
    "- 人口混合は 2020 年人口を層内の自治体抽出重みに使用。面積は緯度補正した概算。人口密度 4,000 人/km² 以上 70%、300 以上 4,000 未満 20%、山間・広域 5%、海側 5 km と領域外各 2.5%。自治体内はポリゴン面積比例で選び内部を一様抽出。居住位置や実トラフィックの再現には限界がある。\n- 京都中心・東京都心の各 0.03° 四方を半数ずつ。太平洋沖は北緯 23〜36°・東経 143〜153° で最近点が 10 km 未満の入力を除外。最悪値の上限を保証する試験ではない。\n- 比較用は JGeoBin 公開 geocode で団体コードと町字 ID が一致した 10 万点を非復元抽出し、緯度経度に独立に ±0.001° の乱数を加えた。両 API は同一順序。lookupInto は同じ出力先を再利用。",
    "## 5. メモリと継続検索",
    "専用プロセスで入力を先に確保し、各スナップショット直前に GC を 2 回実行。単位はバイト。ロード増分はバイナリ読込前から計算。RSS はプロセス全体で他の列と重複する。",
    table(
      ["段階", "arrayBuffers", "heapUsed", "rss"],
      [
        memoryRow("読込前", h.before),
        memoryRow("bin 確保", h.binary),
        memoryRow("初期化後", h.loaded),
        memoryRow("ロード増分", h.delta),
        memoryRow("1 万件ウォーム後", h.warm),
        ...h.series.map((t) => memoryRow(num(t.calls), t)),
        memoryRow("追加連続試験 前", h.preContinuous),
        memoryRow("追加連続試験 後", h.continuous),
      ],
    ),
    "人口混合 lookup の 10 万件ごとの観察で 100 万件後の heapUsed 増分は " +
      num(h.growth) +
      " B。別途、途中の明示的 GC なしで 100 万件連続実行した前後差は " +
      num(h.continuousGrowth) +
      " B。" +
      (h.series.every((t) => t.arrayBuffers === h.warm.arrayBuffers) &&
      h.continuous.arrayBuffers === h.preContinuous.arrayBuffers &&
      Math.abs(h.continuousGrowth) < 65536 &&
      Math.abs(h.growth) < 65536
        ? "バッファ容量は一定で、両試験のヒープ差は 64 KiB 未満。今回の範囲で検索件数に比例するリークの兆候は観測しなかった。"
        : "推移の追加調査が必要。") +
      "長時間運用での無漏洩を保証するものではない。",

    "## 6. クロスランタイム",
    "人口混合の同じ 10 万件を CRC 有効でロード後、1 万件ウォームアップ、5 回計測。各回の町字 ID と status 長から作った 32 bit チェックサムは Node と一致（" +
      rt.expected +
      "）。動作確認用で全フィールドの比較は Phase E を参照。",
    table(
      ["ランタイム", "10 万件中央値 ms", "µs/件", "測定範囲"],
      [
        [
          rt.workerd.version,
          dec(med(rt.workerd.batch)),
          dec(rt.workerd.us),
          "ローカル HTTP 往復込み",
        ],
        ...["chromium", "webkit"].map((name) =>
          rt[name].batch
            ? [
                name + " " + rt[name].version,
                dec(med(rt[name].batch)),
                dec(rt[name].us),
                "専用 Worker 内 performance.now",
              ]
            : [name, "—", "—", "実行ファイルなし"],
        ),
      ],
    ),
    "workerd はホスト側の時計で計測。空リクエスト中央値 " +
      dec(med(rt.workerd.empty)) +
      " ms を差し引いていない。実サービスのネットワーク、デプロイと ARM64 環境は未測定。",
    "## 7. 地理的な区域乖離",
    "国土交通省 [国土数値情報 行政区域データ N03-2025](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2025.html)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）を加工。2025-01-01 版の未簡略化 GeoJSON（JGD2011、" +
      num(m.geo.polygons) +
      " ポリゴン）に対して点の包含を判定した。人口は [e-Stat 統計ダッシュボード](https://dashboard.e-stat.go.jp/) の国勢調査由来のローカル集計 p2020 を使用。境界・人口データは検証専用。バイナリと公開 API には含めない。",
    "5 万点のうち都市は東京 23 区、京都市・大阪市の行政区、郊外は人口密度による代理層。山間は山地を含む広域市等の指定リストから密度 150 人/km² 未満を抽出。市内の地形・住宅用途は判定していない。各層内は人口加重で自治体を選択した。",
    "外周辺を約 1/64 抽出し、辺上の両側 1 m で別の団体コードとなる箇所を境界とした。片側に 2 m〜指定幅の 99% を一様に取り、同じ団体の内部であることを再確認。海側は反対側が陸で、外向き 1 m から 10 km の線分に行政区域がない場合に限定。各帯は独立標本で重なり得る。指定幅は近傍の辺までの上限で、最近接距離の排他的な区間ではない。辺の頂点密度に偏り、入り江や細い海峡は過少となる。",
    "局所平面近似（緯度 111,000 m/°、経度 111,320 cos φ m/°）、E6 丸め、原典精度、ABR との時点差、座標系の微差がある。特に狭い帯と海岸線は概算。海側は行政区域外を使う代理指標で、独立の海岸線・水域マスクは未使用。基準日対応の e-Stat 小地域界は手元になく、大字・町名と丁目の一致率は未測定。",
    "### 陸上の第 1 候補",
    "既定半径 10 km。候補先頭の lgCode の先頭 2 桁・5 桁を N03 と照合した。行政区は別団体として扱う。一致率の分母は空振りを含む各層の全点。越境は候補ありで 5 桁が異なる場合。境界の重点抽出を含むため全国の利用頻度に対する推定値には使えない。",
    table(
      [
        "層",
        "点数",
        "都道府県",
        "市区町村・区",
        "越境",
        "空振り",
        "100 m Recall",
        "100 m 保留",
      ],
      geoRows,
    ),
    "本標本内の欠損 72 自治体は " +
      num(r.landMissing[0].n) +
      " 点で、全越境の " +
      pct(r.landMissing[0].wrong / r.land[0].wrong) +
      " を占める。さらに各自治体 20 点ずつ、計 1,440 点を独立に確認した。別枠で " +
      num(r.missing72[0].wrong) +
      " 点が他自治体を返し、" +
      num(r.missing72[0].noHit) +
      " 点が空振り。代表点の欠落はマージン拡大だけでは補えない。",
    "### 海側",
    table(
      ["帯", "点数", "候補あり", "空振り", "0 m 単独提示", "100 m 保留"],
      ["sea50", "sea500", "sea5000", "sea"].map((k) => {
        const v = r[k][0];
        return [
          k === "sea" ? "全体" : k.slice(3) + " m",
          num(v.n),
          pct(v.hit / v.n),
          num(v.noHit),
          num(v.hit - v.held),
          pct(r[k][100].holdRate),
        ];
      }),
    ),
    "海側の候補は近傍の陸上住所を指す。全問い合わせで areaConfirmed=false と containment=unverified を検査し、海側を市区町村一致・越境 Recall の分母から除いた。",
    "## 8. マージンの選び方",
    "同一座標を 0 / 25 / 50 / 100 m で再検索し、候補先頭が変わらないことを確認した。Recall は陸上で越境した第 1 候補のうち ambiguous となった割合。保留率は各母集団全体に対する ambiguous の割合。共通階層を返す場合も保留に数え、正解への修正は意味しない。",
    "![陸上の保留率と越境捕捉率](../reports/phase-f-tradeoff.svg)",
    table(
      [
        "m",
        "越境保留",
        "Recall",
        "陸上保留",
        "陸上保留率",
        "越境単独",
        "一致単独",
        "海側込み保留率",
      ],
      curve,
    ),
    "### README 向け指針",
    "- 最近傍を一覧表示する用途では既定 0 m を維持し、「最寄りの代表点」と表示する。海側でも " +
      pct(r.sea[0].hit / r.sea[0].n) +
      " に候補が出るため、住所の存在や所属の証明には使わない。\n- 人手確認を組み込む場合は 25 m で陸上 " +
      pct(r.land[25].holdRate) +
      " の保留と " +
      pct(r.land[25].recall) +
      " の越境捕捉。50 m ではそれぞれ " +
      pct(r.land[50].holdRate) +
      " と " +
      pct(r.land[50].recall) +
      "。許容できる保留件数に合わせて選ぶ。\n- 100 m でも越境 " +
      num(r.land[100].wrongSingle) +
      " 件が単独提示のまま残る。所属判定には別途、基準日の合う境界との包含判定が必要。特に欠損地域で自動確定しない。",
    "## 9. 再現手順",
    "プロジェクト直下で実行。Node の開発依存は既存のものを利用。検証用 Python " +
      info.python +
      "、Shapely " +
      info.shapely +
      "（GEOS " +
      info.geos +
      "）、NumPy " +
      info.numpy +
      "。シード " +
      m.seed +
      "。初回は原典を読み込み、以後は原典・人口・監査・生成コードのハッシュと Python 環境が一致すると標本を再利用する。",
    "~~~powershell\npython -m pip install --target data/phase-f/lib --only-binary=:all: shapely==2.1.2 numpy==2.2.6\nnpm run verify:f\n~~~",
    "既存の ../mlit-mcp-worker/node_modules（esbuild " +
      rt.esbuild +
      "、workerd）と ../map-lib-benchmark/node_modules/playwright-core（1.65.2）およびローカル Chrome を検証時のみ使用。環境変数 F_TOOLS、WORKERD、F_PLAYWRIGHT、CHROME、PYTHON で変更可能。JGeoBin は読み取り専用。参照入力と 5 回分の試行値、団体別内訳は [生メトリクス](../reports/phase-f-metrics.json) に記録。",
    table(
      ["入力", "SHA-256"],
      Object.entries(
        Object.fromEntries(
          Object.entries({ ...m.hashes, ...info.hashes, ...m.inputs }).map(
            ([p, h]) => [
              p
                .replaceAll("\\", "/")
                .replace(/^.*\/scripts\/f-geo[.]py$/, "scripts/f-geo.py"),
              h,
            ],
          ),
        ),
      ),
    ),
  ];
  writeFileSync("docs/benchmark-report.md", lines.join("\n\n") + "\n");
}
