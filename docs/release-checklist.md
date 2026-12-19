# JRevGeoBin 0.1.1 公開前レビュー

公開対象は @soratochi/jrevgeobin 0.1.1 と JREV v1.0 全国辞書。

## 機械検証済みの事項

- [x] Node.js 22.14.0、npm 10.9.2、Windows x64。型検査、出荷ビルド、[通常テスト 53/53](../reports/phase-g-test.log)、初版の [npm run verify:g](../reports/phase-g-final.log) の最終終了コードはすべて 0。
- [x] [原典 48 ZIP の再現ビルド](../reports/phase-g-reproducibility.json)。独立した作業先 2 件でビルダーの全 6 出力の SHA-256 が一致した。圧縮前後とも Phase C と一致。展開後の全バイト・CRC・183,387 点を確認。SOURCES.json は読み取り専用の JGeoBin スナップショットと一致。
- [x] [npm pack 監査](../reports/phase-g-pack.json)。dry-run と実 tarball のファイル一覧・サイズ・モードが一致。圧縮 22,854 B、展開 62137 B。全 24 件は package.json、README.md、LICENSE、ATTRIBUTION.md、公開入口とコアの JS 10 件・型定義 10 件。辞書、SOURCES、原本、N03・e-Stat のデータ、検証コード、テスト、ログ、ソースマップの同梱なし。出典説明は ATTRIBUTION.md に収録。
- [x] npm 公開版 `soratochi-jrevgeobin-0.1.1.tgz` の SHA-256 は `ad969d803999043f922de1b27e513c0f7d0141fad5f6036eeb1f5ae22012a03a`。実行時依存ゼロ。ビルド直後と隔離先でのオフライン導入後に Node と workerd 2026-12-03 で検証。README の例、型利用、非公開 API、広い競合、出力先の再利用を確認。
- [x] [Phase E](../reports/phase-e-summary.md) の不一致・不正確定はともにゼロ。[Phase F](benchmark-report.md) は受入 5 項目と追加 p99 に合格。ハッシュ表の重複と絶対パスを生成処理から修正。

## 配布条件

[利用条件](../ATTRIBUTION.md) と [API の制約](../README.md) を参照。辞書のハッシュは Release 添付の SHA256SUMS.txt で照合する。

npm 公開後に GitHub の README の辞書リンクを v0.1.1 に更新した。辞書は同一。上記のサイズとハッシュは公開時の npm 版に対応し、現在のソースから再梱包すると README の差により変わる。公開版の検査は梱包レポートを再生成する前に `node scripts/check-npm-privacy.mjs --public` で行う。

## 再確認コマンド

README の固定原本と開発依存を用意する。workerd 実行ファイルは環境変数 WORKERD に指定でき、既定は隣接する mlit-mcp-worker の Windows 版を参照する。

```sh
npm ci
npm test
npm run verify:g
```

verify:g は型検査、コード・辞書のビルド、dry-run、実 pack、隔離先へのオフライン導入、Node・型・workerd 検証を行う。辞書は dist、監査用アーカイブは data/phase-g 配下に保存し、外部に送信しない。

