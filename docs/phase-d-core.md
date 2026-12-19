# Phase D 検索コアと検証方法

[公開エントリポイント](../src/index.ts) と [公開型](../src/core/types.ts) を利用する。ESM パッケージの公開パスはルートのみ。JS の named export は createReverseGeocoder と formatMachiazaId。検索インスタンスが公開するのは metadata、lookup、lookupInto のみ。リング上限は 6 に固定し、計測時の変更は内部の Search に限定する。公開初期化オプションは verifyChecksum（既定 false）。

```js
import { createReverseGeocoder, formatMachiazaId } from "./dist/src/index.js";

const g = createReverseGeocoder(bytes, { verifyChecksum: true });
const { candidates, ...summary } = g.lookup(35.68, 139.76);
if (summary.machiazaId !== null) console.log(formatMachiazaId(summary.machiazaId));
g.lookupInto(35.01, 135.76, summary, { maxCandidates: 3 });
```

bytes は展開済みの ArrayBuffer または ArrayBufferView。整列したビューは元の領域を参照するため、利用中に変更・転送しない。未整列の入力だけはビューの長さに限定してコピーする。別の JavaScript 実行環境で作られた ArrayBuffer も内部スロットで判別する。MUNI と OAZA の nameSpan は 1〜255 UTF-16 単位に制限する。

## 上位候補と競合判定

返却順位 16 件分の点添字、二乗距離、緯度・経度を確保する。全点座標・全ヒット・距離ベクトルを使うのは [全件走査オラクル](../src/poc/oracle.ts) のみ。共通の [Engine](../src/core/semantics.ts) は入力処理・結果生成・表示名のキャッシュを担当し、[本番探索](../src/core/search.ts) とオラクルが独立に順位と降格を決める。

- 現在の先頭と異なる大字、自治体、親市、都道府県について、最小二乗距離を各 1 個だけ保持する。各階層で新しい点と暫定首位の所属が同じなら更新しない。異なる場合は、既存記録と両点のうち遠い方の距離との最小値を取る。
- 首位が交代した場合、旧首位は新首位の所属外で最も近い既訪問点である。交代しない場合は新しい点が所属外の候補となる。等距離で順位だけが入れ替わる場合も同じ更新が成り立つ。
- K 件を保持した後は新しい点と従来の第 K 位のうち遠い方を、既存の第 K+1 位距離と比較する。最後にこの距離が競合条件を満たすときだけ candidatesTruncated が true になる。K=1 ではこれが第 2 位の判定も兼ねる。
- 曖昧判定は最終首位との距離差で行う。途中で首位が近づいたときに古い競合を残さない。下界と同距離なら走査を続ける。[格子契約](grid-spec-1.md) の枝刈り上限を超えた点は、以後の首位距離と第 K 位距離が増えないため、最終結果に影響しない。

lookup は毎回新しい固定キー順の結果と候補を作る。lookupInto では既存の出力先の全 16 フィールドを毎回上書きする。呼出側で以前の結果を保存する場合は上書き前にコピーする。

## 検証

|コマンド|確認内容|
|---|---|
|npm run typecheck|全体の型整合、公開面の型テスト|
|npm test|破損検査、全件走査との比較、競合・上書き・公開境界|
|npm run verify:d|Node 型なしのコア検査、ビルド、公開パス、依存制約、全国メモリ比較|
|workerd test test/workerd.capnp|ビルド済み ESM と Phase C 全国バイナリを使い、Node 互換フラグなしで検索|

初回は [Phase A](../PHASE_A.md) の data/points.json と data/jrev.bin.br、[Phase C](phase-c-builder.md) の data/phase-c/jrev.bin を用意する。verify:d は [変更前の 3 標本](../reports/phase-d-before.jsonl) を比較基準にし、変更後を各モード 3 回、別プロセスで測り直す。メモリ差は展開後から初期化後まで、両時点で GC を実行する。追加で同一インスタンスに 200 km・曖昧幅 50 km・K=16 を 100 回入力した後の差も記録する。

[メモリ比較](../reports/phase-d-memory.json)・[テストログ](../reports/phase-d-test.log)・[workerd 実行ログ](../reports/phase-d-workerd.log)
