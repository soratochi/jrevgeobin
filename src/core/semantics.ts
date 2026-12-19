import { type Database } from "./loader.js";
import { PREF_NAMES, formatLgCode6 } from "./pref.js";
import { formatChomeLabel } from "./chome-parser.js";
import { band, boxDist2 } from "./distance.js";
import { WX_LUT, METER_PER_SQRT_LUT } from "./distance-lut.js";
import type {
  ReverseGeocodeOptions,
  ReverseCandidate,
  ReverseGeocodeResult,
  ReverseGeocoder,
  MutableReverseSummary,
} from "./types.js";
export const formatMachiazaId = (id: number) => String(id).padStart(7, "0");
const defaults = {};
export abstract class Engine implements ReverseGeocoder {
  readonly metadata;
  protected readonly c;
  private readonly names;
  private readonly codes;
  private readonly towns = new Array<string>(1024);
  private readonly tags = new Uint32Array(1024).fill(0xffffffff);
  private town(o: number) {
    const i = o % 1024;
    if (this.tags[i] !== o) {
      const span = this.c.on[o]!,
        a = span & 0xffffff;
      let name = "";
      for (let j = a; j < a + (span >>> 24); j++)
        name += String.fromCharCode(this.c.pool[j]!);
      this.tags[i] = o;
      this.towns[i] = name;
    }
    return this.towns[i]!;
  }
  private readonly labels = new Map<number, string>();
  protected y = 0;
  x = 0;
  w = 0;
  b = 0;
  radius = 0;
  limit = 0;
  bound = 0;
  k = 1;
  km = 0;
  margin = 0;
  protected readonly top = new Uint32Array(16);
  protected readonly ds = new Float64Array(16);
  // Output slots are indexed by rank, never by the global point id.
  protected readonly topY = new Int32Array(16);
  protected readonly topX = new Int32Array(16);
  protected size = 0;
  protected truncated = false;
  constructor(db: Database) {
    const c = (this.c = db.c);
    this.metadata = db.metadata;
    const decode = (s: number) =>
      String.fromCharCode(
        ...c.pool.subarray(s & 0xffffff, (s & 0xffffff) + (s >>> 24)),
      );
    this.names = Array.from(c.mn, decode);
    this.codes = Array.from(c.lg, formatLgCode6);
    const n = c.coord.length;
    for (let i = 0; i < n; i++) {
      const num = c.num[i]!,
        s = c.suffix[c.town[i]!]!,
        key = s * 65536 + num;
      if (num < 65534 && !this.labels.has(key))
        this.labels.set(key, formatChomeLabel(s, num));
    }
  }
  protected cmp(i: number, j: number) {
    const c = this.c,
      a = c.town[i]!,
      b = c.town[j]!;
    return (
      c.lg[c.muni[a]!]! - c.lg[c.muni[b]!]! ||
      c.id[i]! - c.id[j]! ||
      a - b ||
      c.num[i]! - c.num[j]! ||
      i - j
    );
  }
  // Each backend supplies its own ranking and tie reduction.
  protected abstract scan(): void;
  protected abstract commonLevel(): number; // 5 = unique, 4..0 = oaza through none
  protected city(m: number) {
    return this.c.parent[m] === 65535 ? m : this.c.parent[m]!;
  }
  private candidate(rank: number): ReverseCandidate {
    const c = this.c,
      i = this.top[rank]!,
      o = c.town[i]!,
      m = c.muni[o]!,
      city = this.city(m),
      num = c.num[i]!;
    return {
      matchLevel: num < 65534 ? "chome" : "oaza",
      pref: PREF_NAMES[c.pref[m]!]!,
      muni: this.names[city]!,
      ward: city === m ? null : this.names[m]!,
      oaza: this.town(o),
      chome: num >= 65534 ? null : this.labels.get(c.suffix[o]! * 65536 + num)!,
      lgCode: this.codes[m]!,
      machiazaId: c.id[i]!,
      repLat: this.topY[rank]! / 1e6,
      repLon: this.topX[rank]! / 1e6,
      distanceMeters: Math.sqrt(this.ds[rank]!) * this.km,
    };
  }
  lookup(
    lat: number,
    lon: number,
    options?: ReverseGeocodeOptions,
  ): ReverseGeocodeResult {
    const candidates: ReverseCandidate[] = [];
    const out: MutableReverseSummary & { candidates: ReverseCandidate[] } = {
      status: "invalid_input",
      areaConfirmed: false,
      containment: "unverified",
      matchLevel: "none",
      pref: null,
      muni: null,
      ward: null,
      oaza: null,
      chome: null,
      lgCode: null,
      machiazaId: null,
      repLat: null,
      repLon: null,
      distanceMeters: null,
      ambiguous: false,
      candidatesTruncated: false,
      candidates,
    };
    this.lookupInto(lat, lon, out, options);
    for (let j = 0; j < this.size; j++) candidates.push(this.candidate(j));
    return out;
  }
  lookupInto(
    lat: number,
    lon: number,
    out: MutableReverseSummary,
    options: ReverseGeocodeOptions = defaults,
  ) {
    const {
      maxCandidates: k = 1,
      maxDistanceMeters: r = 10000,
      ambiguityMarginMeters: a = 0,
    } = options;
    if (
      !Number.isInteger(k) ||
      k < 1 ||
      k > 16 ||
      !Number.isFinite(r) ||
      r <= 0 ||
      r > 2e5 ||
      !Number.isFinite(a) ||
      a < 0 ||
      a > 5e4
    )
      throw RangeError("options");
    this.size = 0;
    this.truncated = false;
    out.status = "invalid_input";
    out.areaConfirmed = false;
    out.containment = "unverified";
    out.matchLevel = "none";
    out.pref = out.muni = out.ward = out.oaza = out.chome = out.lgCode = null;
    out.machiazaId = out.repLat = out.repLon = out.distanceMeters = null;
    out.ambiguous = out.candidatesTruncated = false;
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      Math.abs(lat) > 90 ||
      Math.abs(lon) > 180
    )
      return out;
    const y = (this.y = Math.round(lat * 1e6)),
      x = (this.x = Math.round(lon * 1e6)),
      b = (this.b = band(y));
    this.k = k;
    this.radius = r;
    this.margin = a;
    this.km = METER_PER_SQRT_LUT[b]!;
    this.w = WX_LUT[b]!;
    this.bound = this.limit = Math.floor((r / this.km) ** 2);
    if (boxDist2(y, x, 2e7, 46e6, 122e6, 154e6, this.w) > this.limit) {
      out.status = "out_of_bounds";
      return out;
    }
    this.scan();
    if (!this.size) {
      out.status = "out_of_range";
      return out;
    }
    const first = this.top[0]!,
      c = this.c,
      o = c.town[first]!,
      m = c.muni[o]!,
      city = this.city(m),
      pref = c.pref[m]!;
    const level = this.commonLevel();
    out.ambiguous = level !== 5;
    out.status = out.ambiguous ? "ambiguous" : "nearest_unverified";
    out.candidatesTruncated = this.truncated;
    if (level >= 1) {
      out.matchLevel = "pref";
      out.pref = PREF_NAMES[pref]!;
    }
    if (level >= 2) {
      out.matchLevel = "muni";
      out.muni = this.names[city]!;
      out.lgCode = this.codes[city]!;
    }
    if (level >= 3 && city !== m) {
      out.matchLevel = "ward";
      out.ward = this.names[m]!;
      out.lgCode = this.codes[m]!;
    }
    if (level >= 4) {
      out.matchLevel = "oaza";
      out.oaza = this.town(o);
    }
    if (level === 5) {
      const num = c.num[first]!;
      if (num < 65534) {
        out.chome = this.labels.get(c.suffix[o]! * 65536 + num)!;
        out.matchLevel = "chome";
      }
      out.machiazaId = c.id[first]!;
      out.repLat = this.topY[0]! / 1e6;
      out.repLon = this.topX[0]! / 1e6;
      out.distanceMeters = Math.sqrt(this.ds[0]!) * this.km;
    }
    return out;
  }
}
