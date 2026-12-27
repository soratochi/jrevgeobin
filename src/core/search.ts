import { load, type Database } from "./loader.js";
import { Engine } from "./semantics.js";
import type { ReverseGeocoder, ReverseGeocoderInitOptions } from "./types.js";
import {
  distance2,
  boxDist2,
  requiredRingsForRadius,
  prune,
} from "./distance.js";
export type * from "./types.js";
export { formatMachiazaId } from "./semantics.js";
export class Search extends Engine {
  readonly stats = { fallback: 0, blocks: 0, cells: 0, eligible: 0 };
  private readonly indices;
  private readonly lower;
  private readonly blocks;
  private row = 0;
  col = 0;
  ring = -1;
  constructor(
    db: Database,
    private cap = 6,
  ) {
    super(db);
    if (![3, 4, 5, 6].includes(cap)) throw RangeError("cap");
    this.blocks = db.blocks;
    this.indices = new Uint16Array(db.blocks.length);
    this.lower = new Float64Array(db.blocks.length);
  }
  private nextDistance = Infinity;
  private outsideTown = Infinity;
  private outsideMuni = Infinity;
  private outsideCity = Infinity;
  private outsidePref = Infinity;

  private accept(i: number, d: number, y: number, x: number) {
    if (d > this.bound) return;
    if (this.size === this.k) {
      // The smaller of the previous (K+1)th and the loser at the Kth slot.
      this.nextDistance = Math.min(
        this.nextDistance,
        Math.max(d, this.ds[this.k - 1]!),
      );
    }
    if (this.size) {
      // For each group keep the closest outsider relative to the current
      // winner. If the new point wins in a different group, the old winner
      // is now the closest outsider. Otherwise the newcomer is the outsider.
      const c = this.c,
        prev = c.town[this.top[0]!]!,
        town = c.town[i]!;
      if (prev !== town) {
        const other = Math.max(d, this.ds[0]!);
        this.outsideTown = Math.min(this.outsideTown, other);
        const m = c.muni[prev]!,
          n = c.muni[town]!;
        if (m !== n) {
          this.outsideMuni = Math.min(this.outsideMuni, other);
          if (this.city(m) !== this.city(n))
            this.outsideCity = Math.min(this.outsideCity, other);
          if (c.pref[m] !== c.pref[n])
            this.outsidePref = Math.min(this.outsidePref, other);
        }
      }
    }
    let j = this.size;
    while (
      j > 0 &&
      (this.ds[j - 1]! > d ||
        (this.ds[j - 1] === d && this.cmp(i, this.top[j - 1]!) < 0))
    ) {
      if (j < this.k) {
        this.ds[j] = this.ds[j - 1]!;
        this.top[j] = this.top[j - 1]!;
        this.topY[j] = this.topY[j - 1]!;
        this.topX[j] = this.topX[j - 1]!;
      }
      j--;
    }
    if (j < this.k) {
      this.ds[j] = d;
      this.top[j] = i;
      this.topY[j] = y;
      this.topX[j] = x;
      if (this.size < this.k) this.size++;
      if (this.size === this.k)
        this.bound = prune(
          this.limit,
          this.ds[0]!,
          this.ds[this.k - 1]!,
          this.margin / this.km,
        );
    }
  }

  private tied(distance: number, best: number) {
    return (
      distance <= this.limit &&
      (this.margin === 0
        ? distance === this.ds[0]
        : Math.sqrt(distance) * this.km - best <= this.margin)
    );
  }
  protected commonLevel() {
    const best = this.margin === 0 ? 0 : Math.sqrt(this.ds[0]!) * this.km;
    this.truncated = this.tied(this.nextDistance, best);
    if (!this.truncated && (this.size < 2 || !this.tied(this.ds[1]!, best)))
      return 5;
    if (this.tied(this.outsidePref, best)) return 0;
    if (this.tied(this.outsideCity, best)) return 1;
    if (this.tied(this.outsideMuni, best)) return 2;
    return this.tied(this.outsideTown, best) ? 3 : 4;
  }
  private point(i: number, y: number, x: number) {
    const packed = this.c.coord[i]!,
      py = y + (packed >>> 16),
      px = x + (packed & 65535);
    this.accept(i, distance2(py - this.y, px - this.x, this.w), py, px);
  }
  private cell(r: number, t: number) {
    if (r < 0 || r >= 1040 || t < 0 || t >= 1280) return;
    const c = this.c,
      j = c.dir[(r >> 4) * 80 + (t >> 4)]!;
    if (j < 0) return;
    const k = (r % 16) * 16 + (t % 16),
      a = c.base[j]!,
      lo = a + c.start[j * 256 + k]!,
      hi = k === 255 ? c.base[j + 1]! : a + c.start[j * 256 + k + 1]!;
    if (lo === hi) return;
    const y = 2e7 + r * 25000,
      x = 122e6 + t * 25000;
    if (
      boxDist2(this.y, this.x, y, y + 24999, x, x + 24999, this.w) > this.bound
    )
      return;
    this.stats.cells++;
    if (hi - lo <= 32) {
      for (let i = lo; i < hi; i++) this.point(i, y, x);
      return;
    }
    let l = lo,
      h = hi;
    const q = this.x - x;
    while (l < h) {
      const m = (l + h) >> 1;
      if ((c.coord[m]! & 65535) < q) l = m + 1;
      else h = m;
    }
    let left = l - 1,
      right = l;
    while (left >= lo || right < hi) {
      const dl = left >= lo ? q - (c.coord[left]! & 65535) : Infinity,
        dr = right < hi ? (c.coord[right]! & 65535) - q : Infinity,
        dx = Math.min(dl, dr);
      if (this.w * dx * dx > this.bound) break;
      this.point(dl <= dr ? left-- : right++, y, x);
    }
  }
  private unvisited(r: number, t: number) {
    if (Math.max(Math.abs(r - this.row), Math.abs(t - this.col)) > this.ring)
      this.cell(r, t);
  }
  protected scan() {
    this.nextDistance =
      this.outsideTown =
      this.outsideMuni =
      this.outsideCity =
      this.outsidePref =
        Infinity;
    const { x, y, w, c } = this;
    const r = (this.row = Math.floor((y - 2e7) / 25000)),
      t = (this.col = Math.floor((x - 122e6) / 25000));
    this.ring = -1;
    if (y >= 2e7 && y <= 46e6 && x >= 122e6 && x <= 154e6) {
      const row = (this.row = Math.min(1039, r)),
        col = (this.col = Math.min(1279, t));
      const cap = Math.min(
        this.cap,
        requiredRingsForRadius(this.radius, this.b),
      );
      for (let h = 0; h <= cap; h++) {
        this.ring = h;
        for (let i = -h; i <= h; i++) {
          this.cell(row - h, col + i);
          if (h) this.cell(row + h, col + i);
          if (Math.abs(i) < h) {
            this.cell(row + i, col - h);
            this.cell(row + i, col + h);
          }
        }
        const s = row - h,
          n = row + h,
          l = col - h,
          e = col + h;
        const dy = Math.min(
          s <= 0 ? Infinity : y - (2e7 + s * 25000) + 1,
          n >= 1039 ? Infinity : 2e7 + (n + 1) * 25000 - y,
        );
        const dx = Math.min(
          l <= 0 ? Infinity : x - (122e6 + l * 25000) + 1,
          e >= 1279 ? Infinity : 122e6 + (e + 1) * 25000 - x,
        );
        if (Math.min(512 * dy * dy, w * dx * dx) > this.bound) return;
      }
    }
    this.stats.fallback++;
    let count = 0;
    for (let j = 0; j < this.blocks.length; j++) {
      const dy = Math.max(0, c.south[j]! - y, y - c.north[j]!),
        dx = Math.max(0, c.west[j]! - x, x - c.east[j]!);
      if (dy > 2e6 || dx > 3e6) continue;
      const d = distance2(dy, dx, w);
      if (d > this.bound) continue;
      let i = count++;
      while (i && this.lower[i - 1]! > d) {
        this.lower[i] = this.lower[i - 1]!;
        this.indices[i] = this.indices[i - 1]!;
        i--;
      }
      this.lower[i] = d;
      this.indices[i] = j;
    }
    this.stats.eligible += count;
    for (let i = 0; i < count; i++) {
      if (this.lower[i]! > this.bound) break;
      this.stats.blocks++;
      const block = this.blocks[this.indices[i]!]!,
        br = Math.floor(block / 80) * 16,
        bc = (block % 80) * 16;
      const rr = Math.min(15, Math.max(0, r - br)),
        cc = Math.min(15, Math.max(0, t - bc));
      for (let h = 0; h <= 30; h++)
        for (let u = Math.max(0, rr - h); u <= Math.min(15, rr + h); u++) {
          const v = h - Math.abs(rr - u);
          if (cc - v >= 0) this.unvisited(br + u, bc + cc - v);
          if (v && cc + v < 16) this.unvisited(br + u, bc + cc + v);
        }
    }
  }
}
export function createReverseGeocoder(
  input: ArrayBuffer | ArrayBufferView,
  options: ReverseGeocoderInitOptions = {},
): ReverseGeocoder {
  const search = new Search(load(input, options));
  return Object.freeze({
    metadata: Object.freeze(search.metadata),
    lookup: search.lookup.bind(search),
    lookupInto: search.lookupInto.bind(search),
  });
}
