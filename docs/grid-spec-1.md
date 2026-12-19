# gridSpecId 1 と検索契約

[バイナリ仕様 v1.0](format-spec.md) の規範附属書。格子の識別子は 1。リング上限や走査の最適化はバイナリの解釈に影響しない。

## 1. 整数量子化と位置の復元

緯度 y、経度 x の順で扱う。単位は 10⁻⁶ 度（E6）。位置 CSV は十進文字列の小数部を右ゼロ埋めして 6 桁を整数化し、7 桁以上を持つ行を集計する。第 7 桁が 5 以上なら 1 加算する。検索時のみ各軸を Math.round(度 × 1,000,000) で整数化する。

|軸|原点|上端|L2 数|L1 数|
|---|---:|---:|---:|---:|
|緯度|20,000,000|46,000,000|1,040|65|
|経度|122,000,000|154,000,000|1,280|80|

収録点は原点を含み上端を含まない。1 セルは両軸とも 25,000、16 × 16 セルで 400,000 四方の L1 を構成する。南西から北・東へ番号を増やす。整数除算は床関数。

```text
r = floor((y − 20000000) / 25000)
c = floor((x − 122000000) / 25000)
l = floor(r / 16) × 80 + floor(c / 16)
k = (r mod 16) × 16 + (c mod 16)
localCoord = ((localLat << 16) | localLon) >>> 0
y = 20000000 + (16 × floor(l / 80) + floor(k / 16)) × 25000 + localLat
x = 122000000 + (16 × (l mod 80) + k mod 16) × 25000 + localLon
```

localLat、localLon は各セルの南西端からの 0〜24,999。PT は (l, k, localLon, localLat, lgCode5, machiazaId, oazaIdx, chomeNum) の昇順。

空ブロックの l1Dir[l] は −1。有効な l の昇順に連続した j を割り当てる。base = l1PtBase は 0 から N まで狭義増加し、隣接差は 1〜65,535。各 j の start = l2LocalStart は 0 始まりの非減少 256 個。セル k の区間は次式の半開区間で、空セルは両端が等しい。

```text
lo = base[j] + start[256j + k]
hi = k == 255 ? base[j + 1] : base[j] + start[256j + k + 1]
```

## 2. 距離定数と比較

クエリバンドは b = clamp(floor((qLat − 20000000) / 100000), 0, 259)。格子外にも端のバンドを適用する。実行時の定数は [リテラル表](../src/core/distance-lut.ts) に固定し、三角関数で再生成しない。生成時の GRS80 定数と式は次のとおり。

```text
a = 6378137.0
e² = 0.006694380022900788
φ = (20.05 + 0.1b) × π / 180
t = 1 − e² sin²φ
Nφ = a / sqrt(t)
Mφ = a(1 − e²) / t^1.5
w = WX_LUT[b] = round(512 × (Nφ cosφ / Mφ)²)
K = METER_PER_SQRT_LUT[b] = Mφ × (π / 180) × 10⁻⁶ / sqrt(512)
```

各配列の要素を添字順に連結したリトルエンディアン生バイトの SHA-256 を固定する。生成コードの整形や改行は対象外。

|配列|形式|SHA-256|
|---|---|---|
|WX_LUT|260 × U16、先頭 457、末尾 249|2ad2d4cbb46ee038c2ab77d2b1c126d5642b262577cc6a78b6fdeb242a63058d|
|METER_PER_SQRT_LUT|260 × IEEE 754 binary64|b5b5b162d327a973bfe07dd6484ac037a17e5264a89e68b56d6e361fe5cd0105|

```text
D² = 512 × dy² + w × dx²
meters = sqrt(D²) × K
limit = floor((maxDistanceMeters / K)²)
amb = margin == 0 ? first : ceil((sqrt(first) + margin / K)²) + 1
prune = min(limit, max(kth, amb))
```

first、kth は暫定第 1・第 k 候補の二乗距離。k 件未満は prune = limit。矩形下界は各軸で閉区間までの最小差を使う。|dy| > 2,000,000 または |dx| > 3,000,000 は半径上限外。軸内の最大値 6,161,000,000,000,000 は安全整数。範囲外の大値を候補の順位付けに使わない。**下界が prune より厳密に大きいときだけ除外する。** 等距離は (lgCode5, machiazaId, oazaIdx, chomeNum) の昇順。

## 3. 探索手順

1. クエリに対しては日本包含矩形の上下端をともに含める。矩形下界 > limit なら out_of_bounds。矩形外でも半径が届くならリング探索を飛ばして手順 3 へ進む。
2. 格子内は上端ちょうどの行・列だけを 1039・1279 に丸める。中心リング 0 から min(6, ceil(R / K / sqrt(w) / 25000)) まで正方形の外周を走査する。R は半径 m。全セルの範囲を検査し、未走査部分の下界が prune を超えたら終了する。上限 3・4・5・6 の切り替えは内部計測に限る。
3. 各有効 L1 の実点外接矩形に軸フィルタと下界判定を適用する。初期化時に確保した U16[B] と Float64[B] に通過ブロックと下界を格納し、下界昇順に処理する。次の下界 > 更新後の prune で終了。各ブロック内は行列を局所 0〜15 に制限した位置からマンハッタン距離順。距離計算には元のクエリを使う。走査済み・空・下界超過セルは除外する。
4. セル内 32 点以下は線形走査。33 点以上は経度で二分探索し、近い側から左右に展開する。両側の残りの w × dx² が prune を超えれば打ち切る。

## 4. API の観測可能な結果

[型定義](../src/core/types.ts) と [公開エントリポイント](../src/index.ts) が公開契約を表す。既定は半径 10,000 m、maxCandidates 1、ambiguityMarginMeters 0。許容範囲は順に (0, 200000]、整数 1〜16、[0, 50000]。非有限値を含む不正なオプションは RangeError。緯度・経度が非有限または絶対値がそれぞれ 90・180 超なら invalid_input。負のゼロと正のゼロの組は out_of_bounds。国籍や行政界を判定しない。

- 常に areaConfirmed は false、containment は unverified。半径内 0 件は out_of_range。非一致は matchLevel が none、住所・ID・座標・距離が null、候補は空。
- 候補は半径内上位 k 件。競合集合は半径内全点のうち、マージン 0 の場合は最小二乗距離に等しい点、正の場合は最小距離との差が指定 m 以下の点。枝刈り用の切り上げ値を競合判定には使わない。競合数が k を超えたときだけ candidatesTruncated が true。
- 単独なら nearest_unverified。machiazaId は数値。formatMachiazaId で 7 桁表示する。lgCode は検査数字付き 6 桁。番号は 1丁目、1丁、第1地割の形式。
- 2 件以上なら ambiguous。候補表示枠を超えた全競合を含め、以下の最初の共通階層まで返す。下位項目、machiazaId、repLat、repLon、distanceMeters は null。文字列比較は禁止。
- lookupInto は候補配列を除く全フィールドを毎回上書きする。同じオプションに対して lookup と同じ判定を返す。

|全競合の共通添字|matchLevel|団体コード|
|---|---|---|
|oazaIdx|oaza|当該自治体|
|muniIdx|行政区は ward、他は muni|当該自治体|
|親市添字（親なしは自身）|muni、ward は null|親市|
|prefIdx|pref|null|
|共通なし|none|null|
