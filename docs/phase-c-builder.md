# Phase C 全国ビルダー

[凍結した形式](format-spec.md) に従い、ABR の原本から独立した JREV v1.0 を作る。Node.js 22.14、TypeScript のビルド用依存のみを使用する。実行時にネットワークや既存 JGeoBin リポジトリへのアクセスは不要。

## 実行

プロジェクト直下で実行する。通常出力の既定は data/phase-c。既存ディレクトリへの上書きを避けるため、再実行には別名を指定する。

```sh
npm run typecheck
npm run builder -- --out data/phase-c-next
npm run verify:c
npm test
```

verify:c は毎回 data/phase-c-check-* に独立した作業場所を作る。A と B の各プロセスで CSV 展開からやり直し、全出力のハッシュを比較する。保全した data/SOURCES.json の 48 件、CRC、Brotli 展開、Phase B の 20261212 固定ハッシュも照合する。検証記録（reports/phase-c-reproducibility.json、未同梱。公開版の再現記録は [phase-g-reproducibility.json](../reports/phase-g-reproducibility.json) を参照）に各パスとハッシュを残す。異なる基準日のビルドには通常 CLI を使う。

|オプション|既定|役割|
|---|---|---|
|--input|data/raw|入力専用ディレクトリ。CSV、ZIP、gzip を再帰列挙|
|--sources|config/abr-20261212.json|原本のファイル集合、バイト数、SHA-256、基準日|
|--allowlist|config/approved-collisions.json|団体コードと正規化キーで承認した FOLD 衝突|
|--out|data/phase-c|新規出力先。すべて書き終えた後にディレクトリ名を確定|
|--partial|無効|部分データの試験用。47 都道府県・親市 20 件の検査のみ解除|

既定の [原本マニフェスト](../config/abr-20261212.json) と [承認リスト](../config/approved-collisions.json) は、照合済みの JGeoBin 側から本プロジェクトに複製した。原本更新時には files 各要素の file（入力ルートから / 区切り）、bytes、sha256（小文字）を更新する。町字マスターの lastModified はタイムゾーン付き日時を使用する。JST 日付を YYYYMMDD に変換して dataDate と照合する。lastModified がない場合は上位の dataDate を必ず指定する。

## 入力の処理と制約

- ファイル相対パスと ZIP 内 CSV 名は UTF-16 順、各 CSV 内は原本順。SHA-256 を確認したバッファから展開する。ZIP は [既存方式](../src/builder/zip-csv.ts) の Store / Deflate と展開後 CRC 検査、gzip は node:zlib を使う。文字コードは UTF-8。
- [列別名表](../src/builder/csv.ts) で列番号を決める。町字と位置が分離された入力では住居表示フラグを含む完全キーを優先し、該当なしの場合は短縮キーの先頭座標を使用する。完全キーが重複すると最後の有効座標を使う。町字と位置を併せ持つ統合 CSV は同じ行から両方を読み込む。分離型と統合型を同時に投入すると停止する。
- 統合 gzip は合成データで検証した。京都通り名など追加列は未知列として読み飛ばす。新形式の実ファイルによる列名・粒度の確認は残る。認識できない列名は対応表と回帰試験を更新してから採用する。
- [抽出処理](../src/builder/abr-extract.ts) は緯度・経度のどちらかが小数 7 桁以上ならその位置行を 1 回数え、十進文字列から第 7 桁で四捨五入する。rep_srid はヘッダで解決し、空値・列なしは空文字キーで集計する。座標付きで未知の非空 SRID、片軸だけの座標、桁違いの町字 ID は停止対象。0000000 は無名の自治体行だけに許容し、PT に収録しない。
- 出力順は [格子契約](grid-spec-1.md) に従う。圧縮は Brotli quality 11、lgwin 22。再現性の実測範囲は同一原本・設定・Node 版・Windows x64。

## 出力

|ファイル|内容|
|---|---|
|jrev.bin、jrev.bin.br|標準 22 列の全国データと圧縮版|
|manifest.json|原本、承認リスト、圧縮前後のハッシュと CRC|
|audit.md、audit.json|自治体別欠損、合成のみの自治体、同一座標の全組、承認済み衝突と集計|
|missing-slots.json|座標欠損スロット全件。machiazaId が 0 のものは合成との重複|

ビルダー集計（`reports/phase-c-audit.md`、未同梱）の noCoord は合成との共通分を含む。実在スロットの欠損は realMissing で確認する。全欠損自治体数 allMissing は集約対象 0 件の自治体を含む。合成点だけに座標がある自治体は syntheticOnly に分けている。
