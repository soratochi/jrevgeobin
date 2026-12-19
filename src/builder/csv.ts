export const CSV_COLUMN_ALIASES = {
  town: {
    lgCode: ["lg_code", "全国地方公共団体コード"],
    machiazaId: ["machiaza_id", "町字ID", "町字id"],
    machiazaType: ["machiaza_type", "町字区分コード"],
    pref: ["pref", "都道府県名"],
    county: ["county", "郡名"],
    city: ["city", "市区町村名"],
    ward: ["ward", "政令市区名", "行政区名"],
    oazaCho: ["oaza_cho", "大字・町名", "大字町名"],
    chome: ["chome", "丁目名"],
    chomeNumber: ["chome_number", "丁目番号", "丁目名数字"],
    koaza: ["koaza", "小字名"],
    rsdtAddrFlg: ["rsdt_addr_flg", "住居表示フラグ"],
    statusFlg: ["status_flg", "状態フラグ"],
    abltDate: ["ablt_date", "廃止日"],
  },
  pos: {
    lgCode: ["lg_code", "全国地方公共団体コード"],
    machiazaId: ["machiaza_id", "町字ID", "町字id"],
    rsdtAddrFlg: ["rsdt_addr_flg", "住居表示フラグ"],
    repLon: ["rep_lon", "代表点経度"],
    repLat: ["rep_lat", "代表点緯度"],
    repSrid: ["rep_srid", "代表点座標参照系"],
  },
} as const;

export type TownField = keyof typeof CSV_COLUMN_ALIASES.town;
export type PosField = keyof typeof CSV_COLUMN_ALIASES.pos;

export function parseCsvRows(
  text: string,
  onRow: (fields: string[], rowIndex: number) => void,
): void {
  const len = text.length;
  let i = len > 0 && text.charCodeAt(0) === 0xfeff ? 1 : 0;
  let rowIndex = 0;
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;

  while (i < len) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else {
        field += ch;
        i++;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
        i++;
      } else if (ch === ",") {
        fields.push(field);
        field = "";
        i++;
      } else if (ch === "\r" || ch === "\n") {
        fields.push(field);
        field = "";
        if (ch === "\r" && i + 1 < len && text[i + 1] === "\n") i += 2;
        else i++;
        if (fields.length > 1 || (fields.length === 1 && fields[0] !== "")) {
          onRow(fields, rowIndex++);
        }
        fields = [];
      } else {
        field += ch;
        i++;
      }
    }
  }
  if (inQuotes) throw Error("unterminated CSV quote");
  if (field.length > 0 || fields.length > 0) {
    fields.push(field);
    if (fields.length > 1 || (fields.length === 1 && fields[0] !== "")) {
      onRow(fields, rowIndex++);
    }
  }
}

export function buildHeaderIndex<K extends string>(
  header: readonly string[],
  aliases: Readonly<Record<K, readonly string[]>>,
): Record<K, number> {
  const normHeader = header.map((h) => h.trim().toLowerCase());
  const out = {} as Record<K, number>;
  for (const key of Object.keys(aliases) as K[]) {
    const matches = normHeader.filter((name) =>
      aliases[key].some((a) => a.toLowerCase() === name),
    );
    if (matches.length > 1) throw Error("ambiguous header: " + key);
    let found = -1;
    for (const alias of aliases[key]) {
      const idx = normHeader.indexOf(alias.toLowerCase());
      if (idx >= 0) {
        found = idx;
        break;
      }
    }
    out[key] = found;
  }
  return out;
}

export function getField(row: readonly string[], idx: number): string {
  if (idx < 0 || idx >= row.length) return "";
  return (row[idx] ?? "").trim();
}
