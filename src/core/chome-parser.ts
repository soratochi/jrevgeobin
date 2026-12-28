const KANJI_DIGITS: Readonly<Record<string, number>> = {
  〇: 0,
  零: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

/**
 * 位取り漢数字（一〜九、十、十二、二十、二十三、百五 等）および連番漢数字（〇、一二 等）を非負整数へ変換する。
 * 変換不能または 0..65533 の範囲外なら null を返す。
 */
export function parseKanjiNumber(str: string): number | null {
  if (str.length === 0) return null;
  let val = 0;
  if (str.includes("十") || str.includes("百")) {
    let cur = 0;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i]!;
      if (ch === "百") {
        val += (cur === 0 ? 1 : cur) * 100;
        cur = 0;
      } else if (ch === "十") {
        val += (cur === 0 ? 1 : cur) * 10;
        cur = 0;
      } else {
        const d = KANJI_DIGITS[ch];
        if (d === undefined) return null;
        cur = cur * 10 + d;
      }
    }
    val += cur;
  } else {
    for (let i = 0; i < str.length; i++) {
      const d = KANJI_DIGITS[str[i]!];
      if (d === undefined) return null;
      val = val * 10 + d;
    }
  }
  return Number.isInteger(val) && val >= 0 && val <= 0xfffd ? val : null;
}

export function formatChomeLabel(suffixType: number, num: number): string {
  if (suffixType === 1) return `${num}丁目`;
  if (suffixType === 2) return `${num}丁`;
  if (suffixType === 3) return `第${num}地割`;
  return String(num);
}
