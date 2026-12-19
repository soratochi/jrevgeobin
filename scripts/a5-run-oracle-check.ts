import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { subset, run } from "../src/poc/check.js";
import { PREF_NAMES, formatLgCode6 } from "../src/core/pref.js";
import { formatChomeLabel } from "../src/core/chome-parser.js";
import { vincenty } from "../src/poc/vincenty.js";
const { createGeocoder } = await import(
  pathToFileURL(resolve("../jgeobin/dist/index.js")).href
);
const geo = createGeocoder(
  fs.readFileSync("../jgeobin/dist/jgeobin-jp-town.bin"),
  { verifyChecksum: true },
);
const d = subset();
let maxMeters = 0,
  matched = 0,
  primary = 0;
const failures = [];
for (const p of d.points) {
  const t = d.towns[p.o]!,
    m = d.munis[t.m]!,
    lg = formatLgCode6(m.lg);
  const address =
    PREF_NAMES[m.pref]! +
    (d.munis[m.parent]?.name ?? "") +
    m.name +
    t.name +
    (p.c === 65534 ? "1番地" : p.c === 65535 ? "" : formatChomeLabel(t.s, p.c));
  const r = geo.geocode(address);
  const hit = [r, ...r.candidates].find(
    (a) => a.lgCode === lg && a.machiazaId === p.id,
  );
  if (!hit || hit.lat === null || hit.lon === null) {
    failures.push({ address, lg, id: p.id, r });
    continue;
  }
  matched++;
  if (hit === r) primary++;
  maxMeters = Math.max(
    maxMeters,
    vincenty(p.y / 1e6, p.x / 1e6, hit.lat, hit.lon),
  );
}
const cross = {
  total: d.points.length,
  matched,
  primary,
  maxMeters,
  failed: failures.length,
};
console.log(cross);
fs.writeFileSync(
  "reports/forward-failures.json",
  JSON.stringify(failures, null, 2),
);
const result = { ...(await run()), cross };
console.log(result);
fs.writeFileSync("reports/a5.json", JSON.stringify(result, null, 2));
if (failures.length || maxMeters > 7.6 || result.falseConfirmed)
  process.exitCode = 1;
