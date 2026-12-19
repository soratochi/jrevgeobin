# JRevGeoBin v1.0 バイナリ仕様

Phase B 技術凍結版 • v0.1 単体 ABR • gridSpecId 1

本書と [格子・距離・検索契約](grid-spec-1.md) を Phase C 以降の規範とする。00〜09 の原案と差がある場合はこの 2 文書を優先する。[判断記録](phase-b-review.md) の実測件数はスナップショット固有であり、形式の固定長ではない。

## 1. ファイル境界

JREV は正引きの JGEO とヘッダ配置・列ディレクトリの符号化を共有する独立ファイル。多バイト数値はリトルエンディアン。U は符号なし、I は 2 の補数、数字はビット幅。添字は 0 始まり。オフセットは展開済みファイル先頭からのバイト数。Brotli は外装で、標準生成条件は quality 11、lgwin 22。圧縮したバイト列はローダへ直接渡さない。

### ヘッダ（64 B）

|位置 hex|型|フィールド|v1.0 の値・意味|
|---|---|---|---|
|00|4 B|magic|ASCII JREV、4A 52 45 56|
|04|U16|versionMajor|1|
|06|U16|versionMinor|0|
|08|U32|flags|4。bit2 の CRC のみ有効。bit16 は将来のサイドカー用。ほかは全て 0|
|0C|U32|totalBytes|末尾パディング込みの実長。8 の倍数、最大 0xFFFFFFF8|
|10|U32|coordScale|1,000,000|
|14|U32|dataDate|西暦 YYYYMMDD の整数。町字マスター ZIP の Last-Modified を JST に変換した日付|
|18|U16|sectionCount|22|
|1A|U16|headerSize|64|
|1C|U32|checksum|CRC-32/ISO-HDLC|
|20|U32|sourceId|1。bit0 ABR。bit1 位置参照、bit2 N03、その他は 0|
|24|U32|prefCount|47。都道府県名はコアの固定表|
|28|U32|muniCount|M。親市を含む。最大 65,535|
|2C|U32|oazaCount|O|
|30|U32|pointCount|N。合成と欠損を除いた収録数|
|34|U32|strPoolUnits|P。UTF-16 コード単位数|
|38|U16|activeL1Count|B。0〜5,200|
|3A|U16|gridSpecId|1|
|3C|U32|dictSnapshotHash|0|

CRC は反転多項式 0xEDB88320、初期値・最終 XOR ともに 0xFFFFFFFF。0x1C〜0x1F をゼロとみなし、パディング込み全バイトを処理する。保存時の書き込みは必須。読込時は verifyChecksum が true の場合だけ照合する。CRC は発行者認証には使えない。

### ディレクトリ

0x40 から sectionCount 件、各 16 B。+0 は U32 id、+4 は U32 byteOffset、+8 は U32 byteLength、+12 は U32 elemCount。id は bit31 が required、bit8〜30 が tableId、bit0〜7 が colId。型は列定義で決める。必須判定は `(id & 0x80000000) !== 0`。下位 31 bit が同じエントリは重複として拒否する。

標準ライターは下表順に 22 列を出力する。最初の列は 416 B から開始し、各列の実長は要素数 × 要素幅。次の 8 B 境界までゼロで埋め、最終列にも適用する。位置と長さの計算で 32 bit への切り詰めは禁止。

## 2. 標準 22 列

論理 ID は 16 進で required を含まない。先頭 20 列は必須、最後の 2 列は任意。標準出力では任意列も書く。

|ID|列|型|要素数|内容|
|---|---|---|---|---|
|0100|STR_POOL.utf16|U16|P|BOM・終端なし|
|0200|MUNI.nameSpan|U32|M|行政区は区名のみ|
|0201|MUNI.lgCode5|U16|M|団体コードの先頭 5 桁|
|0202|MUNI.parentMuni|U16|M|行政区の親市添字、他は 0xFFFF|
|0203|MUNI.prefIdx|U8|M|0〜46|
|0204|MUNI.muniFlags|U8|M|0 通常、1 親市、2 行政区、4 特別区|
|0300|OAZA.nameSpan|U32|O|大字・町の表示名|
|0301|OAZA.muniIdx|U16|O|MUNI 添字|
|0302|OAZA.suffixType|U8|O|0 なし、1 丁目、2 丁、3 地割|
|0400|GRID.l1Dir|I16|5200|空は −1、有効なら圧縮添字 j|
|0401|GRID.l1MinLat|I32|B|収録点の最小緯度 E6|
|0402|GRID.l1MaxLat|I32|B|最大緯度 E6|
|0403|GRID.l1MinLon|I32|B|最小経度 E6|
|0404|GRID.l1MaxLon|I32|B|最大経度 E6|
|0405|GRID.l1PtBase|U32|B+1|PT の絶対開始添字と末尾 N|
|0406|GRID.l2LocalStart|U16|256B|ブロック内の相対開始添字|
|0500|PT.localCoord|U32|N|上位 16 bit が緯度、下位 16 bit が経度|
|0501|PT.oazaIdx|U32|N|OAZA 添字|
|0502|PT.chomeNum|U16|N|1〜65533、または下記の番兵|
|0503|PT.machiazaId|U32|N|1〜9,999,999、0 は合成用に留保|
|0504|PT.ptFlags|U8|N|bit1 は同一座標の全点。bit0 補完と上位は 0|
|0600|META.jsonUtf8|U8|可変|UTF-8 JSON オブジェクト、BOM なし|

nameSpan の下位 24 bit が開始位置、上位 8 bit が長さ。双方とも UTF-16 単位。全 MUNI、次に全 OAZA の行順で同一表示名の初出だけを登録し、同じ span を再利用する。長さは 1〜255、開始は 2²⁴ 未満、終端は P 以下。OAZA.oazaFlags は設けない。

META の基準形は `{"source":"ABR","dataDate":20261212,"gridSpecId":1}`。日付はヘッダに合わせる。検索のために JSON パースを要求しない。監査詳細は外部レポートに置く。

## 3. 辞書と収録点

ABR の有効な町字に対し団体コード・町字 ID・住居表示フラグで位置を結合し、完全キーがなければ先頭 2 項目で照合する。正規化・FOLD・承認済み衝突の扱いは [移植した集約処理](../src/builder/abr-extract.ts) に従う。未承認衝突はビルドを停止する。小字、京都の通り名、異なる接尾辞を持つ同名町字も JGeoBin の集約粒度に合わせる。

- 都道府県順に非行政区を正規化キー、lgCode5 の順に並べ、その後に親市順の行政区群を同じキー順で置く。親市は全国版で 20 件。行政区の親は同県の親市。東京都特別区は独立自治体として扱う。
- OAZA は MUNI 順に並べ、自治体内で正規化キー、suffixType、表示名、大字コードの順。文字列順は UTF-16 コード単位順。
- 単独大字は 0xFFFF と suffixType 0。番号付きは 1〜65533 と suffixType 1〜3。丁目付き町字内の実在する丁目なし区域は 0xFFFE と suffixType 1〜3。両番兵は検索結果で oaza、chome は null。
- 座標欠損、合成代表点、ID 0 は PT から除く。点が残らない辞書行は保持する。同一座標の実在点は全件保持し、PT の順序と座標復元は [gridSpecId 1](grid-spec-1.md) に従う。

## 4. 読込と互換性

1. Big-Endian 環境を拒否する。入力ビューの byteOffset と byteLength を尊重する。先頭が 8 B 未整列なら同じ長さの新規 Uint8Array へ set でコピーし、整列時は参照する。利用中の入力変更は禁止。
2. ヘッダの固定値、日付の妥当性、実長、ディレクトリ終端を検査する。major が異なる場合、未知の格子、予約ビット、サイドカーは拒否する。1.0 は 22 エントリ固定。より新しい minor は既知必須 20 列の意味を保持し、以下の検査を通った場合だけ許容する。
3. 全区間はディレクトリ終端以降、8 B 整列、実長内、互いに非重複とする。未知列も先に範囲・論理 ID を検査する。未知必須は拒否、未知任意は読み飛ばす。既知列の required、幅、個数の不整合と必須列の欠落は拒否する。任意列がなくても検索結果は変えない。
4. 既定で全 span、親子関係、フラグ、添字、番兵、CSR、座標範囲、セル内経度非減少性、各 L1 の実際の最小・最大座標を検査する。CRC 無効でも省略しない。完全なソート順・インターン・同座標フラグの付与は生成側の責務。
5. 列の意味や型を変える変更は major を更新する。格子・量子化・距離表の互換性を壊す変更には新しい gridSpecId が必要。データのみの更新で識別子を変更しない。
