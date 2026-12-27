import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { gzipSync, brotliDecompressSync } from "node:zlib";
import { extract, micro } from "../src/builder/abr-extract.js";
import { buildFromAbr } from "../src/builder/build.js";
import { sha256, readManifest } from "../src/builder/input.js";
import { build } from "../src/builder/serialize.js";
import { createReverseGeocoder } from "../src/core/search.js";
import { audit } from "../src/builder/audit.js";
const date = 20261212;
const town = "lg_code,machiaza_id,pref,city,oaza_cho,rsdt_addr_flg";
const row = "131016,0000101,東京都,千代田区,試験町,0";
const integrated =
  town +
  ",rep_lat,rep_lon,rep_srid\n" +
  row +
  ",35.1234565,139.1234564,EPSG:6668\n";
function temp(t: TestContext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jrev-c-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function fixtureFiles(dir: string, files: Record<string, string>) {
  for (const [name, value] of Object.entries(files))
    fs.writeFileSync(
      path.join(dir, name),
      name.endsWith(".gz") ? gzipSync(value) : value,
    );
  return extract({ inputDir: dir, dataDate: date });
}
test("column order, 7th decimal on either axis, count a row only once", (t) => {
  const data = fixtureFiles(temp(t), {
    "town.csv": town + "\n" + row + "\n",
    "pos.csv":
      "\uFEFFrep_srid,rep_lon,lg_code,machiaza_id,rep_lat,extra,rsdt_addr_flg\r\n" +
      " EPSG:6668 ,139.1234564,131016,0000101,35.1234565,not-an-SRID,0\r\n" +
      "EPSG:4612,139.10000000,131016,0000102,35.000000,x,0\n" +
      "EPSG:6668,139.123456,131016,0000103,35.0000001,x,0\n" +
      "EPSG:6668,139.123456,131016,0000104,35.000000,x,0\n",
  });
  assert.equal(data.stats.longDecimals, 3);
  assert.deepEqual({ ...data.stats.srid }, { "EPSG:6668": 3, "EPSG:4612": 1 });
  assert.deepEqual(data.d.points, [
    { id: 101, y: 35123457, x: 139123456, c: 65535, o: 0 },
  ]);
  assert.equal(micro("35.9999995"), 36000000);
  const gz = fixtureFiles(temp(t), { "town.csv.gz": integrated });
  assert.deepEqual(build(data.d).bytes, build(gz.d).bytes);
});
test("gzip integrated, Japanese headers, missing SRID, missing points and equal coordinates", (t) => {
  const r = fixtureFiles(temp(t), {
    "new.csv.gz":
      "全国地方公共団体コード,町字ID,都道府県名,市区町村名,大字町名,京都通り名,代表点経度,代表点緯度\n" +
      "131016,0000101,東京都,千代田区,甲,関係なし,139,35\n" +
      "131016,0000201,東京都,千代田区,乙,関係なし,139,35\n" +
      "131016,0000301,東京都,千代田区,丙,関係なし,,\n",
  });
  assert.equal(r.stats.srid[""], 3);
  assert.equal(r.missingSlots.length, 1);
  assert.equal(audit(r).summary.duplicatePairs, 1);
  const g = createReverseGeocoder(build(r.d).bytes, { verifyChecksum: true });
  assert.equal(g.lookup(35, 139).status, "ambiguous");
});
test("zero-id municipality rows stay out of PT", (t) => {
  const a = fixtureFiles(temp(t), {
    "a.csv": integrated + "131016,0000000,東京都,千代田区,,0,,,\n",
  });
  assert.equal(a.stats.zeroIdRows, 1);
  assert.equal(a.d.points.length, 1);
});
test("unsafe IDs, damaged headers, bad coordinates and conflicting adapters fail closed", (t) => {
  for (const [a, b, err] of [
    ["0000101", "10000101", /machiaza_id/],
    ["0000101", "0000000", /reserved/],
    ["rep_lat", "rep_lon", /ambiguous/],
    ["35.1234565", "", /coordinate pair/],
    ["35.1234565", "46.0", /outside/],
    ["EPSG:6668", "EPSG:9999", /rep_srid/],
  ] as const)
    assert.throws(
      () => fixtureFiles(temp(t), { "a.csv": integrated.replace(a, b) }),
      err,
    );
  assert.throws(
    () =>
      fixtureFiles(temp(t), {
        "a.csv": integrated,
        "b.csv": town + "\n" + row,
      }),
    /expected integrated/,
  );
  const { d } = fixtureFiles(temp(t), { "a.csv": integrated });
  d.points[0]!.id = 2 ** 32 + 1;
  assert.throws(() => build(d), /machiazaId/);
});
test("manifest hashes, JST, national guard and isolated output", (t) => {
  const root = temp(t),
    input = path.join(root, "input"),
    sources = path.join(root, "SOURCES.json"),
    out = path.join(root, "out");
  fs.mkdirSync(input);
  const file = "new.csv.gz",
    data = gzipSync(integrated);
  fs.writeFileSync(path.join(input, file), data);
  const manifest = {
    files: [
      {
        file,
        bytes: data.length,
        sha256: sha256(data),
        lastModified: "Fri, 11 Dec 2026 15:40:48 GMT",
      },
    ],
  };
  fs.writeFileSync(sources, JSON.stringify(manifest));
  assert.equal(readManifest(sources).dataDate, date);
  const options = {
    input,
    out,
    sources,
    allowlist: "config/approved-collisions.json",
    partial: true,
  };
  assert.throws(
    () => buildFromAbr({ ...options, partial: false }),
    /incomplete national/,
  );
  assert(!fs.existsSync(out));
  buildFromAbr(options);
  const bin = fs.readFileSync(path.join(out, "jrev.bin"));
  assert.deepEqual(
    brotliDecompressSync(fs.readFileSync(path.join(out, "jrev.bin.br"))),
    bin,
  );
  assert.throws(() => buildFromAbr(options), /already exists/);
  fs.writeFileSync(path.join(input, file), gzipSync(integrated + "\n"));
  assert.throws(() => buildFromAbr({ ...options, out: out + "2" }), /SHA-256/);
  fs.writeFileSync(
    sources,
    JSON.stringify({ ...manifest, dataDate: 20261211 }),
  );
  assert.throws(() => readManifest(sources), /JST/);
  fs.writeFileSync(
    sources,
    JSON.stringify({
      files: [{ ...manifest.files[0]!, lastModified: "2026-12-11T15:40:48" }],
    }),
  );
  assert.throws(() => readManifest(sources), /timezone/);
  fs.writeFileSync(
    sources,
    JSON.stringify({
      files: [
        { ...manifest.files[0]!, lastModified: "2026-12-12T00:40:48+09:00" },
      ],
    }),
  );
  assert.equal(readManifest(sources).dataDate, date);
  fs.writeFileSync(
    sources,
    JSON.stringify({
      files: [{ ...manifest.files[0]!, lastModified: "2026-12-11T15:40:48Z" }],
    }),
  );
  assert.equal(readManifest(sources).dataDate, date);
  fs.writeFileSync(
    sources,
    JSON.stringify({
      files: [{ ...manifest.files[0]!, lastModified: "not-a-dateZ" }],
    }),
  );
  assert.throws(() => readManifest(sources), /invalid lastModified/);
});
