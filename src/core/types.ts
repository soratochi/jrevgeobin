export type ReverseMatchLevel =
  | "chome"
  | "oaza"
  | "ward"
  | "muni"
  | "pref"
  | "none";
/**
 * Search outcome status.
 * `"confirmed_area"` is reserved for future boundary-verified formats; in `0.1.x` / JREV v1.0,
 * unique hits always return `"nearest_unverified"` and never `"confirmed_area"`.
 */
export type ReverseGeocodeStatus =
  | "invalid_input"
  | "out_of_bounds"
  | "out_of_range"
  | "nearest_unverified"
  | "ambiguous"
  | "confirmed_area";
/**
 * Address-area containment state.
 * In `0.1.x` / JREV v1.0, `containment` is always `"unverified"`;
 * `"inside"`, `"outside"`, and `"mismatch"` are reserved for future boundary-verified formats.
 */
export type AreaContainment = "unverified" | "inside" | "outside" | "mismatch";
export interface ReverseGeocodeOptions {
  maxCandidates?: number;
  maxDistanceMeters?: number;
  ambiguityMarginMeters?: number;
}
export interface ReverseCandidate {
  matchLevel: "oaza" | "chome";
  pref: string;
  muni: string;
  /** Designated city ward name; `null` for non-ward municipalities including Tokyo 23 special wards (stored in `muni`). */
  ward: string | null;
  oaza: string;
  chome: string | null;
  lgCode: string;
  machiazaId: number;
  repLat: number;
  repLon: number;
  distanceMeters: number;
}
export interface MutableReverseSummary {
  status: ReverseGeocodeStatus;
  /** Always `false` in `0.1.x` / JREV v1.0 (address-area containment is not verified). */
  areaConfirmed: boolean;
  /** Always `"unverified"` in `0.1.x` / JREV v1.0. */
  containment: AreaContainment;
  matchLevel: ReverseMatchLevel;
  pref: string | null;
  muni: string | null;
  /** Designated city ward name; `null` for non-ward municipalities including Tokyo 23 special wards (which appear in `muni`) and when demoted above ward level. */
  ward: string | null;
  oaza: string | null;
  /** `null` on `"ambiguous"` and non-hit statuses (`"invalid_input"`, `"out_of_bounds"`, `"out_of_range"`). */
  chome: string | null;
  /** 6-digit JIS X 0402 code. On cross-ward ambiguity within a designated city, switches to the parent city's 6-digit code; `null` when demoted to `"pref"` or `"none"`. */
  lgCode: string | null;
  /** `null` on `"ambiguous"` and non-hit statuses. */
  machiazaId: number | null;
  /** `null` on `"ambiguous"` and non-hit statuses. */
  repLat: number | null;
  /** `null` on `"ambiguous"` and non-hit statuses. */
  repLon: number | null;
  /** `null` on `"ambiguous"` and non-hit statuses. */
  distanceMeters: number | null;
  ambiguous: boolean;
  /**
   * `true` only when the number of competing points (tied or within `ambiguityMarginMeters`)
   * exceeds `maxCandidates` — not merely when total in-radius hits exceed `maxCandidates`.
   * Also updated by `lookupInto`.
   */
  candidatesTruncated: boolean;
}
export interface ReverseGeocodeResult extends Readonly<MutableReverseSummary> {
  /** Up to `maxCandidates` nearest points within `maxDistanceMeters` (on `"ambiguous"`, may include non-competing in-radius points beyond the margin). */
  readonly candidates: readonly ReverseCandidate[];
}
export interface ReverseGeocoderInitOptions {
  readonly verifyChecksum?: boolean;
}
export interface ReverseGeocoderMetadata {
  readonly formatVersion: string;
  readonly dataDate: number;
  readonly coordScale: number;
  readonly muniCount: number;
  readonly oazaCount: number;
  readonly pointCount: number;
  /** Always `false` in JREV v1.0. */
  readonly hasSupplementalPos: boolean;
  /** Always `false` in JREV v1.0. */
  readonly hasBoundaryData: boolean;
}
export interface ReverseGeocoder {
  readonly metadata: ReverseGeocoderMetadata;
  lookup(
    lat: number,
    lon: number,
    options?: ReverseGeocodeOptions,
  ): ReverseGeocodeResult;
  lookupInto(
    lat: number,
    lon: number,
    out: MutableReverseSummary,
    options?: ReverseGeocodeOptions,
  ): MutableReverseSummary;
}
