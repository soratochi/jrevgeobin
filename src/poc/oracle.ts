import { Engine } from "../core/semantics.js";
import type { Database } from "../core/loader.js";
import type { Data } from "./model.js";
// Raw extraction order, no index or spatial pruning. Reuse a complete
// ranking prefix and all possible ties only for identical quantized queries.
export class Oracle extends Engine {
  private readonly ys: Int32Array;
  private readonly xs: Int32Array;
  private readonly hits: Uint32Array;
  private readonly distances: Float64Array;
  private lastY = NaN;
  private lastX = NaN;
  private ranked = 0;
  private total = 0;
  constructor(db: Database, d: Data) {
    super({
      ...db,
      c: {
        ...db.c,
        town: Uint32Array.from(d.points, (p) => p.o),
        id: Uint32Array.from(d.points, (p) => p.id),
        num: Uint16Array.from(d.points, (p) => p.c),
      },
    });
    const n = d.points.length;
    this.ys = new Int32Array(n);
    this.xs = new Int32Array(n);
    this.hits = new Uint32Array(n);
    this.distances = new Float64Array(n);
    d.points.forEach((p, i) => {
      this.ys[i] = p.y;
      this.xs[i] = p.x;
    });
  }
  private knownUnique() {
    return (
      this.ranked === 1 ||
      this.ds[1]! > this.limit ||
      (this.margin === 0
        ? this.ds[1] !== this.ds[0]
        : Math.sqrt(this.ds[1]!) * this.km - Math.sqrt(this.ds[0]!) * this.km >
          this.margin)
    );
  }
  protected scan() {
    const { y, x, w, ys, xs, distances: ds } = this;
    if (y !== this.lastY || x !== this.lastX) {
      this.lastY = y;
      this.lastX = x;
      this.total = this.ranked = 0;
      const max = Math.floor((200000 / this.km) ** 2);
      let worst = max;
      for (let i = 0; i < ys.length; i++) {
        const d = 512 * (ys[i]! - y) ** 2 + w * (xs[i]! - x) ** 2;
        if (d > max) continue;
        ds[i] = d;
        this.hits[this.total++] = i;
        if (d > worst) continue;
        let j = 0;
        while (
          j < this.ranked &&
          (this.ds[j]! < d ||
            (this.ds[j] === d && this.cmp(this.top[j]!, i) < 0))
        )
          j++;
        if (j === 16) continue;
        this.ranked = Math.min(this.ranked + 1, 16);
        for (let z = this.ranked - 1; z > j; z--) {
          this.top[z] = this.top[z - 1]!;
          this.ds[z] = this.ds[z - 1]!;
        }
        this.top[j] = i;
        this.ds[j] = d;
        if (this.ranked === 16) worst = this.ds[15]!;
      }
    }
    while (
      this.size < this.k &&
      this.size < this.ranked &&
      this.ds[this.size]! <= this.limit
    )
      this.size++;
    for (let j = 0; j < this.size; j++) {
      const i = this.top[j]!;
      this.topY[j] = ys[i]!;
      this.topX[j] = xs[i]!;
    }
  }
  protected commonLevel() {
    if (this.knownUnique()) return 5;
    const first = this.top[0]!,
      c = this.c,
      o = c.town[first]!,
      m = c.muni[o]!,
      city = this.city(m),
      pref = c.pref[m]!,
      best = Math.sqrt(this.ds[0]!) * this.km,
      a = this.margin;
    let ties = 0,
      level = 4;
    // Exhaustive reference: recheck each hit against the final minimum.
    for (let j = 0; j < this.total; j++) {
      const i = this.hits[j]!,
        d = this.distances[i]!;
      if (
        d > this.limit ||
        (a === 0 ? d !== this.ds[0] : Math.sqrt(d) * this.km - best > a)
      )
        continue;
      ties++;
      const t = c.town[i]!,
        u = c.muni[t]!;
      level = Math.min(
        level,
        t === o
          ? 4
          : u === m
            ? 3
            : this.city(u) === city
              ? 2
              : c.pref[u] === pref
                ? 1
                : 0,
      );
    }
    this.truncated = ties > this.k;
    return ties === 1 ? 5 : level;
  }
}
