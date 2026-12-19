import { formatLgCode6 } from "../core/pref.js";
import { grid, type Point } from "./model.js";
import type { extract } from "./abr-extract.js";

export function audit(result: ReturnType<typeof extract>) {
  const { d, missing, stats, formats, collisionGroups, puaWarnings } = result;
  const covered = new Set<number>(),
    seen = new Map<number, Point>(),
    duplicates = new Map<number, Point[]>();
  const blocks = new Map<number, number>(),
    cells = new Map<number, number>();
  for (const p of d.points) {
    const key = p.y * 160000000 + p.x,
      prev = seen.get(key);
    if (prev) {
      const group = duplicates.get(key) ?? [prev];
      group.push(p);
      duplicates.set(key, group);
    } else seen.set(key, p);
    const i = grid(p),
      j = i >> 8;
    cells.set(i, (cells.get(i) ?? 0) + 1);
    blocks.set(j, (blocks.get(j) ?? 0) + 1);
    covered.add(d.towns[p.o]!.m);
  }
  const duplicateGroups = Array.from(duplicates.values(), (ps) => ({
    latE6: ps[0]!.y,
    lonE6: ps[0]!.x,
    members: ps.map((p) => ({
      lg: formatLgCode6(d.munis[d.towns[p.o]!.m]!.lg),
      oazaIdx: p.o,
      machiazaId: p.id,
      chomeNum: p.c,
    })),
  }));
  const syntheticOnly = d.munis
    .filter(
      (m, i) =>
        m.flags !== 1 &&
        !covered.has(i) &&
        !missing.some((a) => a.lg === formatLgCode6(m.lg)),
    )
    .map((m) => ({ lg: formatLgCode6(m.lg), name: m.name }));
  const max = (v: Iterable<number>) =>
    Array.from(v).reduce((a, b) => Math.max(a, b), 0);
  const summary = {
    dataDate: d.date,
    formats,
    prefectures: new Set(d.munis.map((m) => m.pref)).size,
    munis: d.munis.length,
    parents: d.munis.filter((m) => m.flags === 1).length,
    towns: d.towns.length,
    points: d.points.length,
    ...stats,
    realMissing: stats.noCoord - stats.syntheticMissing,
    allMissing: missing.length,
    syntheticOnly: syntheticOnly.length,
    duplicatePairs: duplicateGroups.reduce(
      (n, g) => n + (g.members.length * (g.members.length - 1)) / 2,
      0,
    ),
    maxMultiplicity: Math.max(
      d.points.length ? 1 : 0,
      max(duplicateGroups.map((g) => g.members.length)),
    ),
    activeL1: blocks.size,
    maxL1: max(blocks.values()),
    maxL2: max(cells.values()),
  };
  const md = [
    "# JRevGeoBin ビルド監査",
    "基準日 " +
      d.date +
      "。集約後の代表点のみを収録。重複座標は全点を保持する。",
    "項目|実測値",
    "---|---",
    ...Object.entries(summary).map(([k, v]) => k + "|" + JSON.stringify(v)),
    "",
    "## 全スロット欠損と集約対象なし",
    "",
    "団体コード|都道府県|自治体|スロット数|分類",
    "---|---|---|---|---",
    ...missing.map((a) =>
      [
        a.lg,
        a.pref,
        a.name,
        a.total,
        !a.total
          ? "集約対象なし"
          : a.hasPos
            ? "位置行あり・採用点なし"
            : "位置行なし",
      ].join("|"),
    ),
    "",
    "## 合成点のみ座標あり",
    "",
    ...syntheticOnly.map((a) => "- " + a.lg + " " + a.name),
    "",
    "## 同一座標（E6）",
    "",
    "緯度|経度|団体コード / 町字ID",
    "---|---|---",
    ...duplicateGroups.map((g) =>
      [
        g.latE6,
        g.lonE6,
        g.members
          .map((m) => m.lg + " / " + String(m.machiazaId).padStart(7, "0"))
          .join("、"),
      ].join("|"),
    ),
    "",
    "## 承認済み FOLD 衝突",
    "",
    ...collisionGroups.map(
      (g) => "- " + g.lg + " " + g.key + " → " + g.names.join("、"),
    ),
    "",
  ].join("\n");
  return {
    summary,
    md,
    detail: {
      summary,
      missing,
      syntheticOnly,
      duplicateGroups,
      collisionGroups,
      puaWarnings,
    },
  };
}
