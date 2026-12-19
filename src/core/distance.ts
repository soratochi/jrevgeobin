import { METER_PER_SQRT_LUT, WX_LUT } from "./distance-lut.js";
export const ORIGIN_LAT_E6 = 20000000,
  MAX_LAT_E6 = 46000000,
  ORIGIN_LON_E6 = 122000000,
  MAX_LON_E6 = 154000000;
export const band = (y: number) =>
  Math.max(0, Math.min(259, Math.floor((y - 2e7) / 1e5)));
export const distance2 = (dy: number, dx: number, w: number) =>
  512 * dy * dy + w * dx * dx;
export function boxDist2(
  y: number,
  x: number,
  s: number,
  n: number,
  l: number,
  r: number,
  w: number,
) {
  return distance2(Math.max(0, s - y, y - n), Math.max(0, l - x, x - r), w);
}
export function requiredRingsForRadius(r: number, b: number) {
  return Math.ceil(r / METER_PER_SQRT_LUT[b]! / Math.sqrt(WX_LUT[b]!) / 25000);
}
export function prune(
  limit: number,
  first: number,
  kth: number,
  marginQ: number,
) {
  return Math.min(
    limit,
    Math.max(
      kth,
      marginQ === 0 ? first : Math.ceil((Math.sqrt(first) + marginQ) ** 2) + 1,
    ),
  );
}
