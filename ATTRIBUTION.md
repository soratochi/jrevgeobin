# 出典・利用条件

## ソフトウェアとデータの区分

- soratochi が作成したソフトウェア（検索コア、ビルダー、検証スクリプト）は [MIT License](LICENSE) で提供します。Copyright (c) 2026 soratochi。
- 別配布の `jrevgeobin-jp-town.bin` と `jrevgeobin-jp-town.bin.br` は、公共データ利用規約（第1.0版、PDL 1.0）準拠のデータを加工したものです。コードの MIT License はこのデータには適用しません。npm パッケージは辞書を含みません。

## デジタル庁の原典

出典：[「アドレス・ベース・レジストリ」](https://dataset.address-br.digital.go.jp/)（デジタル庁）

「アドレス・ベース・レジストリ」（デジタル庁）を加工して作成。加工主体は soratochi です。

- [町字マスター（全国）](https://data.address-br.digital.go.jp/mt_town/mt_town_all.csv.zip) と町字マスター位置参照拡張（47 都道府県、`mt_town_pos_pref01.csv.zip` から `mt_town_pos_pref47.csv.zip`）を使用しました。原典 48 件の URL、Last-Modified、ETag、バイト数、SHA-256 は別配布の `SOURCES.json` に記録しています。地番マスターと地番マスター位置参照は使用していません。
- 基準日 `20261212` は町字マスター ZIP の HTTP Last-Modified（2026-12-11 15:40:48 GMT）を日本時間に換算した日付（2026-12-12 00:40:48 JST）です。各位置参照ファイルの更新日は異なります。
- 町字と位置を結合し、名称の正規化と辞書化を行いました。合成代表点と座標のないレコードを検索点から除き、座標を E6（100 万分の 1 度）に量子化しました。0.40° と 0.025° の 2 段グリッドに並べ、JREV v1.0（SoA 22 列）に変換し、Brotli 圧縮版も作成しました。
- 利用にあたっては [ABR 利用規約](https://www.digital.go.jp/policies/base_registry_address_tos) と [公共データ利用規約 第1.0版](https://www.digital.go.jp/resources/open_data/public_data_license_v1.0) を確認してください。再利用時には出典を明記し、加工を加えた場合はその旨と加工主体も示してください。

配布バイナリおよび検索結果はデジタル庁が作成・承認・保証したものではありません。作成者は完全性、最新性、特定の住所区域への所属や用途への適合性を保証しません。代表点の近さだけで行政上の所属や権利関係を決定しないでください。

## ベンチマーク専用の資料

以下の資料はリポジトリの `docs/benchmark-report.md` の検証にのみ使用しました。**いずれのデータも配布バイナリおよび npm パッケージには一切含まれません。**

- 国土交通省 [国土数値情報「行政区域データ」N03-2025](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-N03-2025.html)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）を soratochi が加工し、標本生成および区域照合に利用。
- [e-Stat 統計ダッシュボード](https://dashboard.e-stat.go.jp/) の国勢調査由来の 2020 年人口集計を soratochi が標本抽出の重みに利用。
