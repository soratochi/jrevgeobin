import { grid, pool, type Data } from "./model.js";
import { schema, type Columns } from "../core/loader.js";
import { computeJGeoBinCrc32 } from "../core/crc32.js";
export function build(d: Data) {
  // Check before writing to typed arrays: a cast can hide invalid input.
  const check = (v: number, lo: number, hi: number, label: string) => {
    if (!Number.isInteger(v) || v < lo || v > hi)
      throw RangeError(label + " out of range: " + v);
  };
  check(d.date, 10000101, 99991231, "dataDate");
  check(d.munis.length, 0, 65535, "muniCount");
  for (const m of d.munis) {
    check(m.lg, 1000, 47999, "lgCode5");
    check(m.pref, 0, 46, "prefIdx");
    check(m.flags, 0, 4, "muniFlags");
    if (m.parent !== 65535)
      check(m.parent, 0, d.munis.length - 1, "parentMuni");
  }
  for (const t of d.towns) {
    check(t.m, 0, d.munis.length - 1, "muniIdx");
    check(t.s, 0, 3, "suffixType");
  }
  for (const p of d.points) {
    check(p.y, 20000000, 45999999, "lat");
    check(p.x, 122000000, 153999999, "lon");
    check(p.o, 0, d.towns.length - 1, "oazaIdx");
    check(p.id, 1, 9999999, "machiazaId");
    check(p.c, 1, 65535, "chomeNum");
  }
  const { units, map } = pool(d),
    ps = d.points.map((p) => ({
      ...p,
      g: grid(p),
      lg: d.munis[d.towns[p.o]!.m]!.lg,
    }));
  ps.sort(
    (a, b) =>
      a.g - b.g ||
      a.x - b.x ||
      a.y - b.y ||
      a.lg - b.lg ||
      a.id - b.id ||
      a.o - b.o ||
      a.c - b.c,
  );
  const active = [...new Set(ps.map((p) => p.g >> 8))],
    m = d.munis.length,
    o = d.towns.length,
    n = ps.length,
    b = active.length;
  const spec = schema(m, o, n, units.length, b),
    meta = new TextEncoder().encode(
      JSON.stringify({ source: "ABR", dataDate: d.date, gridSpecId: 1 }),
    ),
    cols = {} as Columns;
  let size = 416;
  const entries = Object.entries(spec).map(([key, [id, T, len]]) => {
    const count = len < 0 ? meta.length : len,
      a = size,
      z = count * T.BYTES_PER_ELEMENT;
    size += 8 * Math.ceil(z / 8);
    return { key, id, T, count, a, z };
  });
  if (size > 0xfffffff8 || m > 65535) throw RangeError("overflow");
  const bytes = new Uint8Array(size),
    u = new Uint32Array(bytes.buffer);
  u.set([
    0x5645524a,
    1,
    4,
    size,
    1e6,
    d.date,
    64 * 65536 + 22,
    0,
    1,
    47,
    m,
    o,
    n,
    units.length,
    65536 + b,
    0,
  ]);
  entries.forEach(({ key, id, T, count, a, z }, i) => {
    u.set(
      [id + (id === 1284 || id === 1536 ? 0 : 2 ** 31), a, z, count],
      16 + 4 * i,
    );
    Object.assign(cols, { [key]: new T(bytes.buffer, a, count) });
  });
  const c = cols;
  c.pool.set(units);
  c.meta.set(meta);
  c.dir.fill(-1);
  d.munis.forEach((v, i) => {
    c.mn[i] = map.get(v.name)!;
    c.lg[i] = v.lg;
    c.parent[i] = v.parent;
    c.pref[i] = v.pref;
    c.flags[i] = v.flags;
  });
  d.towns.forEach((v, i) => {
    c.on[i] = map.get(v.name)!;
    c.muni[i] = v.m;
    c.suffix[i] = v.s;
  });
  let i = 0;
  active.forEach((l, j) => {
    c.dir[l] = j;
    c.base[j] = i;
    c.south[j] = c.west[j] = 2147483647;
    for (let k = 0; k < 256; k++) {
      c.start[j * 256 + k] = i - c.base[j]!;
      while (i < n && ps[i]!.g === l * 256 + k) {
        const p = ps[i]!;
        c.coord[i] = ((p.y % 25000 << 16) | p.x % 25000) >>> 0;
        c.town[i] = p.o;
        c.id[i] = p.id;
        c.num[i] = p.c;
        if (i && ps[i - 1]!.x === p.x && ps[i - 1]!.y === p.y)
          c.ptFlags[i] = c.ptFlags[i - 1] = 2;
        c.south[j] = Math.min(c.south[j]!, p.y);
        c.north[j] = Math.max(c.north[j]!, p.y);
        c.west[j] = Math.min(c.west[j]!, p.x);
        c.east[j] = Math.max(c.east[j]!, p.x);
        i++;
      }
    }
    if (i - c.base[j]! > 65535) throw RangeError("L1 overflow");
  });
  c.base[b] = n;
  u[7] = computeJGeoBinCrc32(bytes);
  return { bytes, entries };
}
