export type ReverseMatchLevel =
  | "chome"
  | "oaza"
  | "ward"
  | "muni"
  | "pref"
  | "none";
export type ReverseGeocodeStatus =
  | "invalid_input"
  | "out_of_bounds"
  | "out_of_range"
  | "nearest_unverified"
  | "ambiguous"
  | "confirmed_area";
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
  areaConfirmed: boolean;
  containment: AreaContainment;
  matchLevel: ReverseMatchLevel;
  pref: string | null;
  muni: string | null;
  ward: string | null;
  oaza: string | null;
  chome: string | null;
  lgCode: string | null;
  machiazaId: number | null;
  repLat: number | null;
  repLon: number | null;
  distanceMeters: number | null;
  ambiguous: boolean;
  candidatesTruncated: boolean;
}
export interface ReverseGeocodeResult extends Readonly<MutableReverseSummary> {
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
  readonly hasSupplementalPos: boolean;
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
