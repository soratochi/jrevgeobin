# @soratochi/jrevgeobin

**日本の町字代表点を対象に、定義距離で厳密な最近傍を検索します。住所区域への包含は未検証です。** 一意なヒットは `status: 'nearest_unverified'` です。全結果で `areaConfirmed: false`、`containment: 'unverified'` を返します。表示には「最寄りの代表点」などの表現を使ってください。

JREV v1.0 / 基準日 20261212 / 47 都道府県 / 183,387 点。実行時の依存はゼロです。ESM と型定義を提供します。Node.js 22.12 以降、ブラウザ Worker、workerd で利用できます。

## コードと辞書の準備

npm パッケージに辞書は含まれません。[v0.1.1 の辞書ダウンロード](https://github.com/soratochi/jrevgeobin/releases/tag/v0.1.1) から必要なファイルを取得してください（辞書バイナリ JREV v1.0 / 20261212 は v0.1.1 から変更ありません）。npm 版は `npm install @soratochi/jrevgeobin` で導入できます。ソースからは下記の再現ビルドで両方を用意できます。別プロジェクトでローカル版を試すには `npm pack` で生成したファイルを `npm install ./soratochi-jrevgeobin-0.1.2.tgz` で導入し、次の例では辞書を作業ディレクトリに配置してください。

| 別配布ファイル | 内容 |
|---|---|
| `jrevgeobin-jp-town.bin` | 展開済み、4,769,320 B |
| `jrevgeobin-jp-town.bin.br` | Brotli q11、1,888,638 B。展開してから渡す |
| `SOURCES.json` | 原典 48 件の取得情報と SHA-256 |
| `SHA256SUMS.txt` | 上記 3 ファイルの SHA-256 |

## Node.js の例

```js
import { readFileSync } from "node:fs";
import { createReverseGeocoder, formatMachiazaId } from "@soratochi/jrevgeobin";

const bytes = readFileSync("./jrevgeobin-jp-town.bin");
const geo = createReverseGeocoder(bytes, { verifyChecksum: true });
const r = geo.lookup(35.68, 139.76, { maxCandidates: 3 });
if (r.status === "nearest_unverified" && r.machiazaId !== null) {
  console.log(r.lgCode, formatMachiazaId(r.machiazaId), r.distanceMeters);
  // 131016、0031000、代表点までの距離（m）
} else if (r.status === "ambiguous") {
  console.log(r.matchLevel, r.candidates, r.candidatesTruncated);
}

// 候補配列を除く全フィールドを同じ出力先に上書きする。
const { candidates, ...out } = r;
geo.lookupInto(35.01, 135.75, out, { ambiguityMarginMeters: 25 });
console.log(out.status, out.matchLevel);
```

圧縮版の場合は Node.js の `brotliDecompressSync` 等で復元します。ブラウザではバンドラー等で ESM を解決し、`await response.arrayBuffer()` で取得した展開済みデータを渡せます。ロード後はバッファを変更・転送せず、インスタンスを再利用してください。

## API と競合

`createReverseGeocoder(bytes, { verifyChecksum })` は ArrayBuffer またはそのビューを受け取ります。CRC 検証の既定は無効です。`geo.metadata` でデータ日付・件数等を確認できます。緯度、経度の順に十進度で指定します。

| オプション | 既定 | 範囲 |
|---|---:|---|
| maxDistanceMeters | 10,000 | 0 超、200,000 以下 |
| maxCandidates | 1 | 1〜16 の整数 |
| ambiguityMarginMeters | 0 | 0〜50,000 |

不正なオプションは RangeError。非有限座標や地球上の範囲外は `invalid_input`。北緯 20〜46°、東経 122〜154° の日本包含矩形まで検索半径が届かなければ `out_of_bounds`、矩形に届いても候補がなければ `out_of_range`。国境・陸海を区別しないため、近隣国の陸地からも半径内の候補が出得ます。

`lookup` の候補は半径内の近い順です。最近点と同距離、または指定マージン以内の点が複数あれば `ambiguous` となり、全競合の共通階層（大字、行政区、市区町村、都道府県、なし）まで結果を降格します。`ambiguous` 時は `machiazaId`・`repLat`・`repLon`・`distanceMeters`・`chome` が `null` になり、政令指定都市の区をまたぐ競合では `lgCode` が親市の 6 桁コード・`ward` が `null` に切り替わります。東京都特別区は独立自治体として `muni` に入り、`ward` は常に `null` です。表示枠外の競合も考慮し、競合点数（半径内候補数ではなく、同距離またはマージン内の点数）が `maxCandidates` を超える場合に限り `candidatesTruncated` が `true` になります。`ambiguous` 時の `candidates` 配列にはマージン外の半径内候補も含まれ得ます。`lookupInto` の出力先は `MutableReverseSummary` 型で、`maxCandidates` は `candidatesTruncated` 判定にも反映されます。保持したい結果は次の検索前にコピーしてください。

## 精度と使い分け

- 全国全点走査との照合は 340,944 条件、公開 API 1,363,776 回で不一致 0 件でした（[Phase E 検証サマリ](reports/phase-e-summary.md)）。これは定義距離での検索精度です。
- 行政区域を照合した層別標本 50,000 点では、市区町村境 **50 m 以内の 5,000 点で市区町村・行政区一致率 48.28%**。海側 15,000 点でも **90.40%** に候補が出ました（[ベンチマーク報告](docs/benchmark-report.md)・[マージン曲線](reports/phase-f-tradeoff.svg)、生メトリクス JSON は未同梱）。境界を重点抽出した値であり、全国の実利用率には換算できません。大字・丁目の区域一致率は未測定です。
- ABR の位置欠損等により **72 自治体（全欠損 66、合成のみ 6）** に検索点がありません。別枠の各 20 点では 1,440 点中 1,213 点で他自治体を返し、227 点は空振りでした。
- JGeoBin 正引き座標（1/10,000°）と本辞書（1/1,000,000°）の全国照合で最大差は約 **7.5 m**（[Phase E 検証サマリ](reports/phase-e-summary.md)）。緯度帯ごとの平面近似による定義距離と Vincenty 距離の最大相対誤差は、公開バイナリ収録の代表点サンプル 2,000 点（seed 20261212）で **10 km 時 0.175%、200 km 時 0.669%** でした（[Vincenty 誤差検証サマリ](reports/vincenty-error-summary.md)）。保証上限ではありません。

| マージン | 陸上 35,000 点での保留率 | 越境 8,364 件の捕捉率 |
|---|---:|---:|
| 0 m | 1 件（0.003%） | 0.00% |
| 25 m | 6.40% | 5.28% |
| 50 m | 12.59% | 9.76% |
| 100 m | 23.46% | 18.29% |

最寄りの提示には既定 **0 m** を推奨します。人手確認を併用する場合は **25〜50 m** を目安に、保留できる件数に合わせて選んでください。100 m でも越境の多くが単独提示のまま残ります。所属の確定には別途、基準日の合うポリゴンで包含判定してください。

## ソースから再現する

1. リポジトリ直下で Node.js 22.14.0 と npm 10.9.2（検証環境は Windows x64）を用意します。
2. `config/abr-20261212.json` の files に対応する町字マスター 1 件と位置参照拡張 47 件を ZIP のまま `data/raw/` に置きます。原典 URL は更新され得るため、同じ SHA-256 の保存済みスナップショットが必要です。異なる入力では停止します。
3. 次を順に実行します。

```sh
npm ci
npm run build
npm run build:bin
npm test
npm pack --dry-run
```

`dist/` にコード、型定義と別配布の 4 ファイルを生成します。上の例をリポジトリ直下で実行する場合は読込先を `./dist/jrevgeobin-jp-town.bin` に変更します。ビルドは原本と承認済み衝突リストを検査し、圧縮前後の固定 SHA-256 と照合します。開発用出力は `.dev/` に分離しています。詳細はリポジトリの `docs/phase-c-builder.md`、`docs/benchmark-report.md`、`docs/release-checklist.md` を参照してください。

## 利用条件

コードは [MIT License](LICENSE)。辞書は「アドレス・ベース・レジストリ」（デジタル庁）を soratochi が加工して作成した PDL 1.0 準拠データの加工物です。[出典・免責](ATTRIBUTION.md) を参照してください。
