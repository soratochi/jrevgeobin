import { readFileSync, writeFileSync } from "node:fs";
import { createReverseGeocoder } from "../dist/index.js";
import { random } from "../.dev/src/poc/land.js";
import { PREF_NAMES, formatLgCode6 } from "../dist/core/pref.js";
import { formatChomeLabel } from "../dist/core/chome-parser.js";
import { createGeocoder } from "../../jgeobin/dist/index.js";
import assert from "node:assert/strict";
const rand = random(20261212);
const read = (p) => JSON.parse(readFileSync(p));
const save = (name, q) => {
  assert.equal(q.length, 100000);
  const data = Float64Array.from(q.flatMap(([y, x]) => [y, x]));
  writeFileSync("data/phase-f/" + name + ".bin", new Uint8Array(data.buffer));
};
const { mix, samples } = read("data/phase-f/samples.json");
const qs = mix.flat().concat(
  samples.sea5000.slice(0, 2500),
  Array.from({ length: 2500 }, () => [18 + rand(), 120 + rand()]),
);
for (let i = qs.length - 1; i > 0; i--) {
  const j = Math.floor(rand() * (i + 1));
  [qs[i], qs[j]] = [qs[j], qs[i]];
}
save("mix", qs);
save(
  "dense",
  Array.from({ length: 100000 }, (_, i) => [
    (i % 2 ? 35.01 : 35.68) + 0.03 * (rand() - 0.5),
    (i % 2 ? 135.755 : 139.77) + 0.03 * (rand() - 0.5),
  ]),
);
const api = createReverseGeocoder(readFileSync("data/phase-c/jrev.bin"));
const offshore = [];
let hit = 0;
// Open Pacific, east of Honshu and around the Ogasawara islands.
while (offshore.length < 100000) {
  const y = 23 + rand() * 13,
    x = 143 + rand() * 10;
  const r = api.lookup(y, x, { maxDistanceMeters: 200000 });
  if (r.candidates.length && r.candidates[0].distanceMeters < 10000) continue;
  if (r.candidates.length) hit++;
  offshore.push([y, x]);
}
assert(hit && hit < 100000);
save("offshore", offshore);
const forward = createGeocoder(
  readFileSync("../jgeobin/dist/jgeobin-jp-town.bin"),
  { verifyChecksum: true },
);
const { munis, towns, points } = read("data/points.json");
const batch = [];
for (let i = 0; i < 100000; i++) {
  const j = i + Math.floor(rand() * (points.length - i));
  const p = points[j];
  points[j] = points[i];
  points[i] = p;
  const t = towns[p.o],
    m = munis[t.m];
  const address =
    PREF_NAMES[m.pref] +
    (munis[m.parent]?.name ?? "") +
    m.name +
    t.name +
    (p.c === 65534 ? "1番地" : p.c === 65535 ? "" : formatChomeLabel(t.s, p.c));
  const r = forward.geocode(address);
  const a = [r, ...r.candidates].find(
    (z) => z.lgCode === formatLgCode6(m.lg) && z.machiazaId === p.id,
  );
  assert(a && a.lat !== null && a.lon !== null);
  batch.push([a.lat + (rand() - 0.5) * 0.002, a.lon + (rand() - 0.5) * 0.002]);
}
save("forward", batch);
