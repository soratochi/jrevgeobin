import type { ReverseGeocoderInitOptions } from "./types.js";
import { computeJGeoBinCrc32 } from "./crc32.js";
const U = Uint32Array,
  H = Uint16Array,
  B = Uint8Array,
  I = Int32Array;
export function schema(m: number, o: number, n: number, p: number, b: number) {
  return {
    pool: [256, H, p],
    mn: [512, U, m],
    lg: [513, H, m],
    parent: [514, H, m],
    pref: [515, B, m],
    flags: [516, B, m],
    on: [768, U, o],
    muni: [769, H, o],
    suffix: [770, B, o],
    dir: [1024, Int16Array, 5200],
    south: [1025, I, b],
    north: [1026, I, b],
    west: [1027, I, b],
    east: [1028, I, b],
    base: [1029, U, b + 1],
    start: [1030, H, b * 256],
    coord: [1280, U, n],
    town: [1281, U, n],
    num: [1282, H, n],
    id: [1283, U, n],
    ptFlags: [1284, B, n],
    meta: [1536, B, -1],
  } as const;
}
type Schema = ReturnType<typeof schema>;
export type Columns = { [K in keyof Schema]: InstanceType<Schema[K][1]> };
function check(ok: boolean, why: string) {
  if (!ok) throw Error("Invalid JREV " + why);
}
function validDate(date: number) {
  const year = Math.floor(date / 10000);
  const month = Math.floor(date / 100) % 100;
  const day = date % 100;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return (
    year >= 1000 && year <= 9999 && day >= 1 && day <= (days[month - 1] ?? 0)
  );
}

// The intrinsic getter checks the internal slot even across JS realms, where
// instanceof ArrayBuffer can be false. Do not accept arbitrary array-like objects.
const bufferLength = Object.getOwnPropertyDescriptor(
  ArrayBuffer.prototype,
  "byteLength",
)!.get!;
export function load(
  input: ArrayBuffer | ArrayBufferView,
  options: ReverseGeocoderInitOptions = {},
) {
  check(new B(new H([1]).buffer)[0] === 1, "endianness");
  const isView = ArrayBuffer.isView(input);
  const length: number = isView ? input.byteLength : bufferLength.call(input);
  if (length < 64) throw Error("Invalid JREV truncated header");
  let bytes = isView
    ? new B(input.buffer, input.byteOffset, input.byteLength)
    : new B(input);
  if (bytes.byteOffset % 8) {
    const copy = new B(bytes.length);
    copy.set(bytes);
    bytes = copy;
  }
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length),
    u = (i: number) => v.getUint32(i, true),
    h = (i: number) => v.getUint16(i, true);

  const minor = h(6),
    sections = h(24),
    dataStart = 64 + sections * 16;
  check(
    u(0) === 0x5645524a &&
      h(4) === 1 &&
      u(8) === 4 &&
      u(12) === bytes.length &&
      bytes.length % 8 === 0 &&
      u(16) === 1e6 &&
      validDate(u(20)) &&
      (minor === 0 ? sections === 22 : sections >= 20) &&
      dataStart <= bytes.length &&
      h(26) === 64 &&
      u(32) === 1 &&
      u(36) === 47 &&
      h(58) === 1 &&
      !u(60),
    "header",
  );
  if (options.verifyChecksum)
    check(computeJGeoBinCrc32(bytes) === u(28), "CRC");
  const m = u(40),
    o = u(44),
    n = u(48),
    p = u(52),
    b = h(56);
  check(m <= 65535 && b <= 5200, "counts");
  const spec = schema(m, o, n, p, b),
    keys = Object.keys(spec) as (keyof Schema)[],
    cols = { ptFlags: new B(0), meta: new B(0) } as Columns,
    seen = new Set<number>(),
    ranges: [number, number][] = [];
  for (let i = 64; i < dataStart; i += 16) {
    const raw = u(i),
      id = raw & 0x7fffffff,
      a = u(i + 4),
      z = u(i + 8),
      count = u(i + 12);
    const key = keys.find((k) => spec[k][0] === id);
    const required = (raw & 0x80000000) !== 0;
    check(!seen.has(id), "duplicate logical id");
    seen.add(id);
    check(a >= dataStart && a % 8 === 0 && a + z <= bytes.length, "range");
    if (z) ranges.push([a, a + z]);
    if (!key) {
      check(!required, "unknown required column");
      continue;
    }
    const [, T, len] = spec[key];
    check(
      required === (id !== 1284 && id !== 1536) &&
        count * T.BYTES_PER_ELEMENT === z &&
        (len < 0 || count === len),
      "directory",
    );
    Object.assign(cols, {
      [key]: new T(bytes.buffer as ArrayBuffer, bytes.byteOffset + a, count),
    });
  }
  ranges.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < ranges.length; i++)
    check(ranges[i - 1]![1] <= ranges[i]![0], "overlap");
  for (const key of keys) {
    if (key !== "ptFlags" && key !== "meta")
      check(seen.has(spec[key][0]), "missing " + key);
  }

  const c = cols;
  for (const spans of [c.mn, c.on])
    for (const s of spans)
      check(s >>> 24 > 0 && (s & 0xffffff) + (s >>> 24) <= p, "span");
  for (let i = 0; i < m; i++) {
    const f = c.flags[i]!,
      a = c.parent[i]!;
    check(
      c.pref[i]! <= 46 &&
        Math.floor(c.lg[i]! / 1000) === c.pref[i]! + 1 &&
        [0, 1, 2, 4].includes(f) &&
        (f === 2
          ? a < m && c.flags[a] === 1 && c.pref[a] === c.pref[i]
          : a === 65535),
      "muni",
    );
  }
  for (let i = 0; i < o; i++)
    check(c.muni[i]! < m && c.suffix[i]! <= 3, "town");
  check(c.base[0] === 0 && c.base[b] === n, "base");
  const blocks = new H(b);
  let next = 0;
  for (let l = 0; l < 5200; l++) {
    const j = c.dir[l]!;
    if (j === -1) continue;
    check(j === next++ && j < b, "dir");
    blocks[j] = l;
    const a = c.base[j]!,
      end = c.base[j + 1]!;
    check(
      end > a && end <= n && end - a <= 65535 && c.start[j * 256] === 0,
      "base",
    );
    let south = Infinity,
      north = 0,
      west = Infinity,
      east = 0;
    for (let k = 0; k < 256; k++) {
      const t = j * 256 + k,
        lo = a + c.start[t]!,
        hi = k === 255 ? end : a + c.start[t + 1]!;
      check(lo <= hi && hi <= end, "csr");
      let prev = -1;
      for (let i = lo; i < hi; i++) {
        const y = c.coord[i]! >>> 16,
          x = c.coord[i]! & 65535;
        check(
          y < 25000 &&
            x < 25000 &&
            x >= prev &&
            c.town[i]! < o &&
            c.id[i]! > 0 &&
            c.id[i]! <= 9999999 &&
            c.num[i]! > 0 &&
            (c.num[i] === 65535) === (c.suffix[c.town[i]!] === 0) &&
            ((c.ptFlags[i] ?? 0) & ~2) === 0,
          "point",
        );
        prev = x;
        const lat = 2e7 + Math.floor(l / 80) * 4e5 + (k >> 4) * 25000 + y,
          lon = 122e6 + (l % 80) * 4e5 + (k % 16) * 25000 + x;
        south = Math.min(lat, south);
        north = Math.max(lat, north);
        west = Math.min(lon, west);
        east = Math.max(lon, east);
      }
    }
    check(
      c.south[j] === south &&
        c.north[j] === north &&
        c.west[j] === west &&
        c.east[j] === east,
      "MBR",
    );
  }
  check(next === b, "active");
  return {
    c,
    blocks,
    metadata: {
      formatVersion: "1." + minor,
      dataDate: u(20),
      coordScale: 1e6,
      muniCount: m,
      oazaCount: o,
      pointCount: n,
      hasSupplementalPos: false,
      hasBoundaryData: false,
    },
  };
}
export type Database = ReturnType<typeof load>;
