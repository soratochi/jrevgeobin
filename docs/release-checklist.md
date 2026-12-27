# JRevGeoBin 0.1.2 公開前レビュー

公開対象は `@soratochi/jrevgeobin` 0.1.2 と JREV v1.0 全国辞書（20261212、v0.1.1 から変更なし）。

## 過去の機械検証記録（0.1.0 / 0.1.1）

- [x] Node.js 22.14.0、npm 10.9.2、Windows x64。型検査、出荷ビルド、[通常テスト 53/53（0.1.0 実行ログ）](../reports/phase-g-test.log)、初版の [npm run verify:g（0.1.0 実行ログ）](../reports/phase-g-final.log) の最終終了コードはすべて 0。
- [x] [原典 48 ZIP の再現ビルド](../reports/phase-g-reproducibility.json)。独立した作業先 2 件でビルダーの全 6 出力の SHA-256 が一致した。圧縮前後とも Phase C と一致。展開後の全バイト・CRC・183,387 点を確認。SOURCES.json は読み取り専用の JGeoBin スナップショットと一致。
- [x] [npm pack 監査（0.1.1 時点の記録）](../reports/phase-g-pack.json)。dry-run と実 tarball のファイル一覧・サイズ・モードが一致。圧縮 22,854 B、展開 62,137 B。全 24 件は package.json、README.md、LICENSE、ATTRIBUTION.md、公開入口とコアの JS 10 件・型定義 10 件。辞書、SOURCES、原本、N03・e-Stat のデータ、検証コード、テスト、ログ、ソースマップの同梱なし。出典説明は ATTRIBUTION.md に収録。
- [x] npm 公開版 `soratochi-jrevgeobin-0.1.1.tgz` の SHA-256 は `ad969d803999043f922de1b27e513c0f7d0141fad5f6036eeb1f5ae22012a03a`。実行時依存ゼロ。ビルド直後と隔離先でのオフライン導入後に Node と workerd 2026-12-03 で検証。README の例、型利用、非公開 API、広い競合、出力先の再利用を確認。
- [x] [Phase E](../reports/phase-e-summary.md) の不一致・不正確定はともにゼロ。[Phase F](benchmark-report.md) は受入 5 項目と追加 p99 に合格。ハッシュ表の重複と絶対パスを生成処理から修正。

## 配布条件・再梱包差分と辞書アセット方針

[利用条件](../ATTRIBUTION.md) と [API の制約](../README.md) を参照。辞書のハッシュは Release 添付の `SHA256SUMS.txt` で照合する。

- **辞書アセット方針（v0.1.2）**: npm パッケージには辞書を含めない。JREV v1.0（`20261212`、`jrevgeobin-jp-town.bin` SHA-256 `326594b6ab33e99bc1e968f570b5b68e6dd87726d6990904d4017f42020c7cf5`）は `v0.1.1` から不変のため、GitHub Release `v0.1.2` 作成時は `v0.1.1` と同一の 4 ファイル（`jrevgeobin-jp-town.bin`、`jrevgeobin-jp-town.bin.br`、`SOURCES.json`、`SHA256SUMS.txt`）を添付する運用（`v0.1.0` → `v0.1.1` と同様）を推奨する。README のダウンロードリンクは公開済み `v0.1.1` Release を参照している（`v0.1.2` Release に 4 ファイル添付後は必要に応じて差し替え）。
- **再梱包時の差分**: `reports/phase-g-pack.json` のサイズ・ハッシュは `0.1.1` 公開時の npm 版に対応する。`0.1.1` 公開後に `package.json`（privacy フック・`0.1.2` 化・`test:national` 追加）、`README.md`（制約補足・リンク整理）、`src/core/*`（遅延キャッシュ・`sqrt` 共通化・JSDoc・未使用コード削除）が更新されたため、再梱包時のサイズとハッシュは変わる。公開済み `0.1.1` の検査を梱包レポート再生成前に行う場合は `node scripts/check-npm-privacy.mjs --public` を使う。

## 再確認コマンド

合成フィクスチャのみを使う単体テストと、全国データ（`data/points.json`）に依存する検証を分離した。

```sh
npm ci
npm run typecheck
npm run typecheck:core
npm run build
npm test
npm run test:national
npm run privacy:pack
```

`npm run test:national` は `data/points.json` 不在時に明示的にスキップする。原典 48 ZIP からの辞書ビルドと検証を一括実行する場合は `npm run verify:g` を使う（workerd 実行ファイルは環境変数 `WORKERD` で指定可能）。辞書は `dist/`、監査用アーカイブは `data/phase-g/` 配下に保存し、外部に送信しない。

