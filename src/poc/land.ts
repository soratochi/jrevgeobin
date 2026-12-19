import fs from "node:fs";
type XY = [number, number];
type Polygon = XY[][];
type Feature = {
  properties: { c: string };
  geometry: { type: string; coordinates: Polygon | Polygon[] };
};
export const source =
  "../japan-railway-history-map/public/data/municipalities_pop.geojson";
export function random(seed: number) {
  return () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
export function land() {
  const features: Feature[] = JSON.parse(
    fs.readFileSync(source, "utf8"),
  ).features;
  let area = 0;
  const polygons = features.flatMap(({ properties: { c }, geometry: g }) =>
    (g.type === "Polygon"
      ? [g.coordinates as Polygon]
      : (g.coordinates as Polygon[])
    ).map((rings) => {
      let l = 180,
        r = 0,
        b = 90,
        t = 0;
      for (const [x, y] of rings[0]!) {
        l = Math.min(l, x);
        r = Math.max(r, x);
        b = Math.min(b, y);
        t = Math.max(t, y);
      }
      const size = (r - l) * (t - b) * Math.cos((b * Math.PI) / 180);
      area += size;
      return { l, r, b, t, rings, c, size, area };
    }),
  );
  const rand = random(42);
  function sample(code?: string) {
    const local = code
      ? polygons.filter((p) => p.c === code).sort((a, b) => b.size - a.size)[0]
      : null;
    if (code && !local) throw Error(code);
    for (let n = 0; n < 100000; n++) {
      const u = rand() * area;
      let i = 0,
        j = polygons.length;
      while (i < j) {
        const k = (i + j) >> 1;
        if (polygons[k]!.area < u) i = k + 1;
        else j = k;
      }
      const { l, r, b, t, rings, c } = local ?? polygons[i]!;
      const x = l + (r - l) * rand(),
        y = b + (t - b) * rand();
      if (
        rand() * Math.cos((b * Math.PI) / 180) >
        Math.cos((y * Math.PI) / 180)
      )
        continue;
      let inside = false;
      for (const ring of rings) {
        let [a, h] = ring.at(-1)!;
        for (const [v, w] of ring) {
          if (h > y !== w > y && x < a + ((v - a) * (y - h)) / (w - h))
            inside = !inside;
          a = v;
          h = w;
        }
      }
      if (inside) return { x, y, c };
    }
    throw Error("land sample " + code);
  }
  return sample;
}
