import fs from "node:fs";
import { parseKanjiNumber } from "../core/chome-parser.js";

import { DEFAULT_FOLD, applyFold } from "../core/fold.js";
import { preprocessLayer1 } from "../core/normalize.js";
import { formatLgCode6 } from "../core/pref.js";
import {
  CSV_COLUMN_ALIASES,
  type PosField,
  type TownField,
  buildHeaderIndex,
  getField,
  parseCsvRows,
} from "./csv.js";
import { inputs, type Source } from "./input.js";

export interface BuildOptions {
  readonly inputDir: string;
  readonly allowlistPath?: string;

  readonly dataDate: number;
  readonly expected?: readonly Source[];
  readonly logger?: (msg: string) => void;
}

interface RawTownRow {
  readonly lgCode: string;
  readonly lgCode5: number;
  readonly machiazaIdStr: string;
  readonly machiazaIdNum: number;
  readonly pref: string;
  readonly city: string;
  readonly ward: string;
  readonly oazaCho: string;
  readonly chome: string;
  readonly chomeNumberStr: string;
  readonly koaza: string;
  readonly rsdtAddrFlg: string;
}

interface PosCoord {
  readonly qLat: number;
  readonly qLon: number;
}

interface SlotBuild {
  readonly chomeNum: number;
  readonly machiazaId: number;
  readonly qLat: number | null;
  readonly qLon: number | null;
}

interface OazaBuild {
  readonly lgCode: string;
  readonly lgCode5: number;
  readonly oazaCode4: string;
  readonly rawName: string;
  readonly nameWithoutPrefix: string;
  readonly layer1NoPrefix: string;
  readonly searchKey: string;
  readonly suffixType: number;
  readonly slots: SlotBuild[];
}

interface MuniBuild {
  readonly lgCode: string;
  readonly lgCode5: number;
  readonly prefIdx: number;
  readonly prefName: string;
  readonly cityName: string;
  readonly wardName: string;
  readonly displayName: string;
  readonly searchKey: string;
  isParentCity: boolean;
  readonly isWard: boolean;
  readonly isSpecialWard: boolean;
  readonly parentLgCode5: number | null;
  parentMuniIdx: number;
  readonly oazas: OazaBuild[];
}

const KOAZA_CHIWARI_RE = /^第?[0-9０-９〇零一二三四五六七八九十百]+地割$/;

function compareUtf16(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  for (let i = 0; i < limit; i++) {
    const diff = a.charCodeAt(i) - b.charCodeAt(i);
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

function stripOazaPrefix(name: string): string {
  if (name.startsWith("大字") && name.length > 2) return name.slice(2);
  if (name.startsWith("字") && name.length > 1) return name.slice(1);
  return name;
}

function parseNumberToken(raw: string): number | null {
  const norm = preprocessLayer1(raw)
    .replace(/^第/, "")
    .replace(/(丁目|地割|丁)$/, "");
  if (/^\d+$/.test(norm)) {
    const n = Number(norm);
    return Number.isInteger(n) && n >= 0 && n <= 0xfffd ? n : null;
  }
  return parseKanjiNumber(norm);
}

function detectSuffixAndNumber(row: RawTownRow): {
  readonly suffixType: number;
  readonly chomeNum: number | null;
} {
  if (row.chome !== "" || row.chomeNumberStr !== "") {
    let suffixType = 0;
    if (row.chome.endsWith("丁目")) suffixType = 1;
    else if (row.chome.endsWith("地割")) suffixType = 3;
    else if (row.chome.endsWith("丁")) suffixType = 2;

    let num: number | null = null;
    if (row.chomeNumberStr !== "" && /^\d+$/.test(row.chomeNumberStr)) {
      const parsed = Number(row.chomeNumberStr);
      if (parsed > 0xfffd)
        throw Error("chome_number overflow: " + row.chomeNumberStr);
      num = parsed;
    }
    if (num === null && row.chome !== "") {
      num = parseNumberToken(row.chome);
    }
    return { suffixType, chomeNum: num };
  }
  if (row.koaza !== "" && KOAZA_CHIWARI_RE.test(row.koaza)) {
    const num = parseNumberToken(row.koaza);
    if (num !== null) return { suffixType: 3, chomeNum: num };
  }
  return { suffixType: 0, chomeNum: null };
}

// Synthetic points are excluded. Only presence matters for NO_COORD auditing.
function syntheticPresence(slots: readonly SlotBuild[]) {
  return slots.some((p) => p.qLat !== null) ? { qLat: 0, qLon: 0 } : null;
}
function loadApprovedCollisions(allowlistPath?: string): Set<string> {
  const set = new Set<string>();
  if (!allowlistPath) return set;
  const raw = JSON.parse(fs.readFileSync(allowlistPath, "utf8")) as {
    entries?: Array<{ lgCode5?: number; key?: string }>;
  };
  for (const e of raw.entries ?? []) {
    if (typeof e.lgCode5 === "number" && typeof e.key === "string") {
      set.add(`${e.lgCode5}:${e.key}`);
    }
  }
  return set;
}

export function extract(options: BuildOptions) {
  const log = options.logger ?? (() => {});
  const sources: Source[] = [],
    collisionGroups: { lg: string; key: string; names: string[] }[] = [];
  const formats = new Set<string>();
  let positionRows = 0,
    zeroIdRows = 0;
  const approvedKeys = loadApprovedCollisions(options.allowlistPath);
  const srid: Record<string, number> = Object.create(null),
    posCodes = new Set<string>();
  let longDecimals = 0,
    collisions = 0;

  const townRows: RawTownRow[] = [];
  const posByFullKey = new Map<string, PosCoord>();
  const posByShortKey = new Map<string, PosCoord>();
  const puaWarnings: string[] = [];
  const puaSeen = new Set<number>();

  const checkPua = (text: string, ctx: string): void => {
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c >= 0xe000 && c <= 0xf8ff && !puaSeen.has(c)) {
        puaSeen.add(c);
        const msg = `PUA character U+${c.toString(16).toUpperCase().padStart(4, "0")} detected (${ctx})`;
        puaWarnings.push(msg);
        log(`[WARN] ${msg}`);
      }
    }
  };

  const ingestCsv = (text: string): void => {
    let townIdx: Record<TownField, number> | null = null;
    let posIdx: Record<PosField, number> | null = null;
    let width = 0,
      rows = 0;
    parseCsvRows(text, (fields, rowIndex) => {
      if (rowIndex === 0) {
        width = fields.length;
        const t = buildHeaderIndex(fields, CSV_COLUMN_ALIASES.town),
          p = buildHeaderIndex(fields, CSV_COLUMN_ALIASES.pos);
        if (t.lgCode < 0 || t.machiazaId < 0)
          throw Error("missing lg_code or machiaza_id");
        if (t.oazaCho >= 0) {
          if (t.city < 0 || t.pref < 0) throw Error("missing city or pref");
          townIdx = t;
        }
        if (p.repLon >= 0 || p.repLat >= 0) {
          if (p.repLat < 0 || p.repLon < 0)
            throw Error("incomplete coordinate columns");
          posIdx = p;
        }
        if (!townIdx && !posIdx) throw Error("unknown ABR header");
        formats.add(townIdx ? (posIdx ? "integrated" : "town") : "pos");
        return;
      }
      rows++;
      if (fields.length !== width)
        throw Error("column count at row " + (rowIndex + 1));
      if (townIdx && getField(fields, townIdx.abltDate) !== "") return;
      const idx = townIdx ?? posIdx!;
      const code = getField(fields, idx.lgCode),
        id = getField(fields, idx.machiazaId);
      if (!/^\d{7}$/.test(id))
        throw Error("invalid machiaza_id at row " + (rowIndex + 1) + ": " + id);
      if (
        !/^\d{6}$/.test(code) ||
        Number(code.slice(0, 2)) < 1 ||
        Number(code.slice(0, 2)) > 47 ||
        formatLgCode6(Number(code.slice(0, 5))) !== code
      )
        throw Error("invalid lg_code: " + code);
      if (id === "0000000") {
        if (
          !townIdx ||
          getField(fields, townIdx.oazaCho) ||
          getField(fields, townIdx.koaza) ||
          getField(fields, townIdx.chome)
        )
          throw Error("reserved machiaza_id 0000000");
        zeroIdRows++;
      }
      if (posIdx) {
        positionRows++;
        const lgCode = code,
          machiazaId = id;
        const rsdt = getField(fields, posIdx.rsdtAddrFlg);
        const lat = getField(fields, posIdx.repLat);
        const lon = getField(fields, posIdx.repLon);
        const ref = getField(fields, posIdx.repSrid);
        srid[ref] = (srid[ref] ?? 0) + 1;
        posCodes.add(lgCode);
        if (/\.\d{7}/.test(lat) || /\.\d{7}/.test(lon)) longDecimals++;
        if (lat || lon) {
          if (!lat || !lon || machiazaId === "0000000")
            throw Error(
              "invalid coordinate pair: " + lgCode + "/" + machiazaId,
            );
          if (ref && !/^(EPSG:)?(6668|4612|4326)$/i.test(ref))
            throw Error("unknown rep_srid: " + ref);
          const coord: PosCoord = { qLat: micro(lat), qLon: micro(lon) };
          if (
            coord.qLat < 20000000 ||
            coord.qLat >= 46000000 ||
            coord.qLon < 122000000 ||
            coord.qLon >= 154000000
          )
            throw Error(
              "coordinate outside grid: " + lgCode + "/" + machiazaId,
            );
          posByFullKey.set(`${lgCode}|${machiazaId}|${rsdt}`, coord);
          if (!posByShortKey.has(`${lgCode}|${machiazaId}`)) {
            posByShortKey.set(`${lgCode}|${machiazaId}`, coord);
          }
        }
      }
      if (townIdx) {
        const lgCode = code,
          lgCode5 = Number(code.slice(0, 5)),
          machiazaIdStr = id,
          machiazaIdNum = Number(id);
        const pref = getField(fields, townIdx.pref);
        const city = getField(fields, townIdx.city);
        const ward = getField(fields, townIdx.ward);
        const oazaCho = getField(fields, townIdx.oazaCho);
        const chome = getField(fields, townIdx.chome);
        const koaza = getField(fields, townIdx.koaza);

        checkPua(oazaCho, `${pref}${city}${ward}${oazaCho}`);
        checkPua(koaza, `${pref}${city}${ward}${oazaCho}${koaza}`);

        townRows.push({
          lgCode,
          lgCode5,
          machiazaIdStr,
          machiazaIdNum,
          pref,
          city,
          ward,
          oazaCho,
          chome,
          chomeNumberStr: getField(fields, townIdx.chomeNumber),
          koaza,
          rsdtAddrFlg: getField(fields, townIdx.rsdtAddrFlg),
        });
      }
    });
    if (!rows) throw Error("empty CSV");
  };

  for (const { source, entries } of inputs(
    options.inputDir,
    options.expected,
  )) {
    sources.push(source);
    for (const ent of entries) {
      try {
        ingestCsv(ent.content);
      } catch (e) {
        throw Error(source.file + " / " + ent.entryName + ": " + String(e), {
          cause: e,
        });
      }
    }
  }
  if (
    formats.has("integrated")
      ? formats.size !== 1
      : !formats.has("town") || !formats.has("pos")
  )
    throw Error("expected integrated CSV or separate town and pos files");
  // 1) MUNI 登録（一般市区町村・特別区・行政区を登録後、(prefIdx, cityName) 単位で政令市親市を自動登録）
  const muniByLg5 = new Map<number, MuniBuild>();
  const wardGroupMinLg5 = new Map<
    string,
    {
      prefIdx: number;
      prefName: string;
      cityName: string;
      minLg5: number;
      wards: MuniBuild[];
    }
  >();

  for (const r of townRows) {
    const prefIdx = Math.floor(r.lgCode5 / 1000) - 1;
    if (prefIdx < 0 || prefIdx > 46) continue;
    if (!muniByLg5.has(r.lgCode5)) {
      const isWard = r.ward !== "";
      const isSpecialWard = !isWard && prefIdx === 12 && r.city.endsWith("区");
      const displayName = isWard ? r.ward : r.city;
      const entry: MuniBuild = {
        lgCode: r.lgCode,
        lgCode5: r.lgCode5,
        prefIdx,
        prefName: r.pref,
        cityName: r.city,
        wardName: r.ward,
        displayName,
        searchKey: applyFold(preprocessLayer1(displayName), DEFAULT_FOLD),
        isParentCity: false,
        isWard,
        isSpecialWard,
        parentLgCode5: null,
        parentMuniIdx: 0xffff,
        oazas: [],
      };
      muniByLg5.set(r.lgCode5, entry);

      if (isWard) {
        const key = `${prefIdx}|${r.city}`;
        let grp = wardGroupMinLg5.get(key);
        if (!grp) {
          grp = {
            prefIdx,
            prefName: r.pref,
            cityName: r.city,
            minLg5: r.lgCode5,
            wards: [],
          };
          wardGroupMinLg5.set(key, grp);
        }
        if (r.lgCode5 < grp.minLg5) grp.minLg5 = r.lgCode5;
        grp.wards.push(entry);
      }
    }
  }

  // 全 20 政令市親市の登録（親市コード = 最小行政区コードの 10 の位切り捨て：例 27141->27140, 22138->22130）
  for (const grp of wardGroupMinLg5.values()) {
    const parentLg5 = Math.floor(grp.minLg5 / 10) * 10;
    for (const w of grp.wards) {
      (w as { parentLgCode5: number | null }).parentLgCode5 = parentLg5;
    }
    const existingParent = muniByLg5.get(parentLg5);
    if (existingParent) {
      existingParent.isParentCity = true;
    } else {
      muniByLg5.set(parentLg5, {
        lgCode: formatLgCode6(parentLg5),
        lgCode5: parentLg5,
        prefIdx: grp.prefIdx,
        prefName: grp.prefName,
        cityName: grp.cityName,
        wardName: "",
        displayName: grp.cityName,
        searchKey: applyFold(preprocessLayer1(grp.cityName), DEFAULT_FOLD),
        isParentCity: true,
        isWard: false,
        isSpecialWard: false,
        parentLgCode5: null,
        parentMuniIdx: 0xffff,
        oazas: [],
      });
    }
  }

  // 2) (lgCode5, oazaCode4, baseOaza) 単位で集約し、さらに suffixType ごとに分離（§4.2）
  interface RawGroup {
    readonly lgCode: string;
    readonly lgCode5: number;
    readonly oazaCode4: string;
    readonly rawName: string;
    readonly rows: RawTownRow[];
  }
  const groupsByMuni = new Map<number, Map<string, RawGroup>>();
  for (const r of townRows) {
    if (!muniByLg5.has(r.lgCode5)) continue;
    const baseName = r.oazaCho !== "" ? r.oazaCho : r.koaza;
    if (baseName === "") continue;
    const oazaCode4 = r.machiazaIdStr.slice(0, 4);
    const gKey =
      r.oazaCho !== ""
        ? `${oazaCode4}|${baseName}`
        : `K|${r.machiazaIdStr}|${baseName}`;

    let mMap = groupsByMuni.get(r.lgCode5);
    if (!mMap) {
      mMap = new Map<string, RawGroup>();
      groupsByMuni.set(r.lgCode5, mMap);
    }
    let grp = mMap.get(gKey);
    if (!grp) {
      grp = {
        lgCode: r.lgCode,
        lgCode5: r.lgCode5,
        oazaCode4,
        rawName: baseName,
        rows: [],
      };
      mMap.set(gKey, grp);
    }
    grp.rows.push(r);
  }

  const lookupCoord = (r: RawTownRow): PosCoord | null => {
    const hit =
      posByFullKey.get(`${r.lgCode}|${r.machiazaIdStr}|${r.rsdtAddrFlg}`) ??
      posByShortKey.get(`${r.lgCode}|${r.machiazaIdStr}`);
    if (hit) return hit;
    return null;
  };

  // 3) OAZA・SLOT 構築 & medoid 確定（Step ①）
  for (const [lg5, gMap] of groupsByMuni) {
    const muni = muniByLg5.get(lg5)!;
    for (const grp of gMap.values()) {
      const bySuffix = new Map<number, Map<number, SlotBuild>>();
      const noChomeDirect: Array<{ row: RawTownRow; coord: PosCoord | null }> =
        [];
      const koazaOnly: Array<{ row: RawTownRow; coord: PosCoord | null }> = [];

      for (const row of grp.rows) {
        const det = detectSuffixAndNumber(row);
        const coord = lookupCoord(row);
        if (det.chomeNum !== null && det.suffixType !== 0) {
          let sMap = bySuffix.get(det.suffixType);
          if (!sMap) {
            sMap = new Map<number, SlotBuild>();
            bySuffix.set(det.suffixType, sMap);
          }
          const prev = sMap.get(det.chomeNum);
          if (!prev || (prev.qLat === null && coord !== null)) {
            sMap.set(det.chomeNum, {
              chomeNum: det.chomeNum,
              machiazaId: row.machiazaIdNum,
              qLat: coord ? coord.qLat : null,
              qLon: coord ? coord.qLon : null,
            });
          }
        } else if (row.oazaCho !== "" && row.koaza !== "") {
          koazaOnly.push({ row, coord });
        } else {
          noChomeDirect.push({ row, coord });
        }
      }

      const stripped = stripOazaPrefix(grp.rawName);
      const layer1NoPrefix = preprocessLayer1(stripped);
      const searchKey = applyFold(layer1NoPrefix, DEFAULT_FOLD);

      if (bySuffix.size === 0) {
        // 単独大字（1 スロット 0xFFFF のみ）
        const slots: SlotBuild[] = [];
        if (noChomeDirect.length > 0) {
          const picked =
            noChomeDirect.find((x) => x.coord !== null) ?? noChomeDirect[0]!;
          slots.push({
            chomeNum: 0xffff,
            machiazaId: picked.row.machiazaIdNum,
            qLat: picked.coord ? picked.coord.qLat : null,
            qLon: picked.coord ? picked.coord.qLon : null,
          });
        } else {
          const subSlots: SlotBuild[] = koazaOnly.map((x) => ({
            chomeNum: 0xfffe,
            machiazaId: x.row.machiazaIdNum,
            qLat: x.coord ? x.coord.qLat : null,
            qLon: x.coord ? x.coord.qLon : null,
          }));
          const med = syntheticPresence(subSlots);
          slots.push({
            chomeNum: 0xffff,
            machiazaId: 0,
            qLat: med ? med.qLat : null,
            qLon: med ? med.qLon : null,
          });
        }
        muni.oazas.push({
          lgCode: grp.lgCode,
          lgCode5: grp.lgCode5,
          oazaCode4: grp.oazaCode4,
          rawName: grp.rawName,
          nameWithoutPrefix: stripped,
          layer1NoPrefix,
          searchKey,
          suffixType: 0,
          slots,
        });
      } else {
        // suffixType ごとに別 OAZA グループへ分離（岩手県 16 件の丁目/地割混在対応）
        const sortedSuffixes = [...bySuffix.keys()].sort((a, b) => a - b);
        for (let sIdx = 0; sIdx < sortedSuffixes.length; sIdx++) {
          const st = sortedSuffixes[sIdx]!;
          const numberedSlots = [...bySuffix.get(st)!.values()].sort(
            (a, b) => a.chomeNum - b.chomeNum,
          );
          const extraSubSlots: SlotBuild[] = [...numberedSlots];

          // 丁目なし区域（0xFFFE）は先頭 suffixType グループに紐づける
          if (
            sIdx === 0 &&
            (noChomeDirect.length > 0 || koazaOnly.length > 0)
          ) {
            if (noChomeDirect.length > 0) {
              const picked =
                noChomeDirect.find((x) => x.coord !== null) ??
                noChomeDirect[0]!;
              extraSubSlots.push({
                chomeNum: 0xfffe,
                machiazaId: picked.row.machiazaIdNum,
                qLat: picked.coord ? picked.coord.qLat : null,
                qLon: picked.coord ? picked.coord.qLon : null,
              });
            } else {
              const koazaSlots: SlotBuild[] = koazaOnly.map((x) => ({
                chomeNum: 0xfffe,
                machiazaId: x.row.machiazaIdNum,
                qLat: x.coord ? x.coord.qLat : null,
                qLon: x.coord ? x.coord.qLon : null,
              }));
              const medK = syntheticPresence(koazaSlots);
              extraSubSlots.push({
                chomeNum: 0xfffe,
                machiazaId: 0,
                qLat: medK ? medK.qLat : null,
                qLon: medK ? medK.qLon : null,
              });
            }
          }

          const med = syntheticPresence(extraSubSlots);
          const slots: SlotBuild[] = [
            {
              chomeNum: 0xffff,
              machiazaId: 0, // 合成代表点は格納 0
              qLat: med ? med.qLat : null,
              qLon: med ? med.qLon : null,
            },
            ...extraSubSlots,
          ];
          muni.oazas.push({
            lgCode: grp.lgCode,
            lgCode5: grp.lgCode5,
            oazaCode4: grp.oazaCode4,
            rawName: grp.rawName,
            nameWithoutPrefix: stripped,
            layer1NoPrefix,
            searchKey,
            suffixType: st,
            slots,
          });
        }
      }
    }
  }
  // 5) MUNI 物理配置（県ごと非行政区ブロック -> 親市ごと行政区ブロック）
  const orderedMunis: MuniBuild[] = [];

  for (let p = 0; p < 47; p++) {
    const nonWards = [...muniByLg5.values()]
      .filter((m) => m.prefIdx === p && !m.isWard)
      .sort(
        (a, b) =>
          compareUtf16(a.searchKey, b.searchKey) || a.lgCode5 - b.lgCode5,
      );
    const nwStart = orderedMunis.length;
    for (const m of nonWards) orderedMunis.push(m);
    const nwEnd = orderedMunis.length;

    for (let idx = nwStart; idx < nwEnd; idx++) {
      const parent = orderedMunis[idx]!;
      if (!parent.isParentCity) continue;
      const wards = [...muniByLg5.values()]
        .filter((w) => w.isWard && w.parentLgCode5 === parent.lgCode5)
        .sort(
          (a, b) =>
            compareUtf16(a.searchKey, b.searchKey) || a.lgCode5 - b.lgCode5,
        );
      if (wards.length > 255) {
        throw new RangeError(`wardCount exceeds 255 for ${parent.displayName}`);
      }
      for (const w of wards) {
        w.parentMuniIdx = idx;
        orderedMunis.push(w);
      }
    }
  }

  // OAZA ソート・未承認 FOLD 衝突検証
  const unapprovedErrors: string[] = [];

  for (let mIdx = 0; mIdx < orderedMunis.length; mIdx++) {
    const m = orderedMunis[mIdx]!;
    m.oazas.sort(
      (a, b) =>
        compareUtf16(a.searchKey, b.searchKey) ||
        a.suffixType - b.suffixType ||
        compareUtf16(a.rawName, b.rawName) ||
        compareUtf16(a.oazaCode4, b.oazaCode4),
    );

    const byKey = new Map<string, OazaBuild[]>();
    for (const o of m.oazas) {
      let list = byKey.get(o.searchKey);
      if (!list) {
        list = [];
        byKey.set(o.searchKey, list);
      }
      list.push(o);
    }

    // §6.1: 未承認 FOLD 衝突検証
    for (const [key, list] of byKey) {
      if (list.length <= 1) continue;
      const distinctRaw = new Set(list.map((x) => x.rawName));
      const distinctNoPrefix = new Set(list.map((x) => x.nameWithoutPrefix));
      if (distinctRaw.size > 1 && distinctNoPrefix.size > 1) {
        collisions++;
        collisionGroups.push({ lg: m.lgCode, key, names: [...distinctRaw] });
        if (!approvedKeys.has(`${m.lgCode5}:${key}`)) {
          unapprovedErrors.push(
            `${m.lgCode} ${m.prefName}${m.cityName}${m.wardName} key="${key}": ${[...distinctRaw].join(" / ")}`,
          );
        }
      }
    }
  }
  if (unapprovedErrors.length) throw Error(unapprovedErrors.join("\n"));
  const d: Data = {
    date: options.dataDate,
    munis: orderedMunis.map((m) => ({
      name: m.displayName,
      lg: m.lgCode5,
      parent: m.parentMuniIdx,
      pref: m.prefIdx,
      flags: m.isWard ? 2 : m.isParentCity ? 1 : m.isSpecialWard ? 4 : 0,
    })),
    towns: [],
    points: [],
  };
  let synthetic = 0,
    noCoord = 0,
    syntheticMissing = 0;
  const missing = [],
    missingSlots = [];
  for (const [m, a] of orderedMunis.entries()) {
    let total = 0,
      lost = 0;
    for (const t of a.oazas) {
      const o = d.towns.push({ name: t.rawName, m, s: t.suffixType }) - 1;
      for (const p of t.slots) {
        total++;
        if (p.qLat === null || p.qLon === null) {
          lost++;
          noCoord++;
          missingSlots.push({
            lg: a.lgCode,
            oazaIdx: o,
            name: t.rawName,
            chomeNum: p.chomeNum,
            machiazaId: p.machiazaId,
          });
        }
        if (!p.machiazaId) {
          synthetic++;
          if (p.qLat === null) syntheticMissing++;
          continue;
        }
        if (p.qLat !== null && p.qLon !== null)
          d.points.push({
            o,
            y: p.qLat,
            x: p.qLon,
            c: p.chomeNum,
            id: p.machiazaId,
          });
      }
    }
    if (!a.isParentCity && lost === total)
      missing.push({
        lg: a.lgCode,
        pref: a.prefName,
        name: a.cityName + a.wardName,
        total,
        hasPos: posCodes.has(a.lgCode),
      });
  }
  return {
    d,
    missing,
    missingSlots,
    sources,
    collisionGroups,
    puaWarnings,
    formats: [...formats],
    stats: {
      positionRows,
      zeroIdRows,
      activeTownRows: townRows.length,
      synthetic,
      noCoord,
      syntheticMissing,
      collisions,
      longDecimals,
      srid,
    },
  };
}
import type { Data } from "./model.js";
export function micro(s: string) {
  if (!/^\d+(\.\d+)?$/.test(s)) throw Error(s);
  const [a, f = ""] = s.split(".");
  return (
    Number(a + f.padEnd(6, "0").slice(0, 6)) + Number((f[6] ?? "0") >= "5")
  );
}
