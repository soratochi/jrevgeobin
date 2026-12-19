import { execFileSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
} from "node:fs";
import { resolve, relative, join } from "node:path";
import { createHash } from "node:crypto";
import { brotliDecompressSync } from "node:zlib";
import assert from "node:assert/strict";
import * as api from "@soratochi/jrevgeobin";
const read = readFileSync,
  text = (p) => read(p, "utf8");
const hash = (p) => createHash("sha256").update(read(p)).digest("hex");
const rel = (p, dir = ".") => relative(dir, p).replaceAll("\\", "/");
const npm = (args, cwd = ".") =>
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args, "--silent", "--offline"],
    { cwd, encoding: "utf8" },
  );
const name = "@soratochi/jrevgeobin";
const bin = "dist/jrevgeobin-jp-town.bin";
const raw = read(bin),
  expanded = brotliDecompressSync(read(bin + ".br"));
assert(raw.equals(expanded));
assert.deepEqual(Object.keys(api), [
  "createReverseGeocoder",
  "formatMachiazaId",
]);
for (const bytes of [raw, expanded]) {
  const g = api.createReverseGeocoder(bytes, { verifyChecksum: true });
  assert.equal(g.metadata.pointCount, 183387);
  assert.equal(g.metadata.dataDate, 20261212);
  assert.equal(
    api.formatMachiazaId(g.lookup(35.68, 139.76).machiazaId),
    "0031000",
  );
}
const source = JSON.parse(text("dist/SOURCES.json"));
assert.deepEqual(source, JSON.parse(text("config/abr-20261212.json")));
const hashes = {};
for (const f of [bin, bin + ".br", "dist/SOURCES.json"]) {
  const sum = hash(f);
  assert(
    text("dist/SHA256SUMS.txt")
      .split(/\r?\n/)
      .includes(sum + "  " + f.slice(5)),
  );
  hashes[f] = sum;
}
const workerd = resolve(
  process.env.WORKERD ??
    "../mlit-mcp-worker/node_modules/@cloudflare/workerd-windows-64/bin/workerd.exe",
);
const folder = mkdtempSync("data/phase-g/pack-");
const worker = (stage, dist) => {
  const config = join(folder, stage + ".capnp");
  const template = text("test/workerd.capnp")
    .replace(
      'embed "workerd-smoke.js"',
      'embed "' + rel("test/workerd-smoke.js", folder) + '"',
    )
    .replaceAll("../dist/", rel(dist, folder) + "/")
    .replace("../data/phase-c/jrev.bin", rel(bin, folder));
  writeFileSync(config, template);
  execFileSync(workerd, ["test", config], { stdio: "inherit" });
};
worker("build", "dist");
const allowed = [
  "ATTRIBUTION.md",
  "LICENSE",
  "README.md",
  "package.json",
  ...[
    "index",
    ...[
      "chome-parser",
      "crc32",
      "distance-lut",
      "distance",
      "loader",
      "pref",
      "search",
      "semantics",
      "types",
    ].map((k) => "core/" + k),
  ].flatMap((k) => ["dist/" + k + ".d.ts", "dist/" + k + ".js"]),
].sort();
function pack(dry) {
  const [info] = JSON.parse(
    npm([
      "pack",
      "--json",
      "--pack-destination",
      folder,
      ...(dry ? ["--dry-run"] : []),
    ]),
  );
  assert.equal(info.name, name);
  assert.deepEqual(info.files.map((f) => f.path).sort(), allowed);
  assert.deepEqual(info.bundled, []);
  return info;
}
const dry = pack(true),
  actual = pack(false);
assert.deepEqual(actual.files, dry.files);
const archive = join(folder, actual.filename);
const consumer = join(folder, "consumer");
mkdirSync(consumer);
writeFileSync(
  join(consumer, "package.json"),
  JSON.stringify({ private: true, type: "module" }),
);
npm(
  [
    "install",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--no-package-lock",
    resolve(archive),
  ],
  consumer,
);
const root = join(consumer, "node_modules", name);
const installed = JSON.parse(text(join(root, "package.json")));
assert.deepEqual(installed.dependencies ?? {}, {});
assert.deepEqual(Object.keys(installed.exports), ["."]);
const installedFiles = readdirSync(root, {
  recursive: true,
  withFileTypes: true,
})
  .filter((f) => f.isFile())
  .map((f) => rel(join(f.parentPath, f.name), root))
  .sort();
assert.deepEqual(installedFiles, allowed);
for (const file of allowed) {
  const p = join(root, file);
  if (file !== "package.json") assert.equal(hash(p), hash(file), file);
  if (file.startsWith("dist/"))
    assert(!/node:|N03|e-Stat|phase-[a-g]|\.\.\//i.test(text(p)), file);
}
const example = text("README.md").replaceAll("\r","").split("```js\n")[1].split("```")[0];
writeFileSync(
  join(consumer, "smoke.mjs"),
  example.replace("./jrevgeobin-jp-town.bin", rel(bin, consumer)) +
    `
import assert from "node:assert/strict"
import * as api from "@soratochi/jrevgeobin"
assert.deepEqual(Object.keys(api),["createReverseGeocoder","formatMachiazaId"])
assert.equal(r.status,"nearest_unverified")
assert.equal(r.areaConfirmed,false)
assert.equal(r.containment,"unverified")
assert.equal(r.lgCode,"131016")
assert.equal(formatMachiazaId(r.machiazaId),"0031000")
assert(geo.lookupInto(NaN,0,out)===out)
assert.equal(out.status,"invalid_input")
assert.equal(out.lgCode,null)
await assert.rejects(import("@soratochi/jrevgeobin/dist/core/search.js"),{code:"ERR_PACKAGE_PATH_NOT_EXPORTED"})
`,
);
execFileSync(process.execPath, ["smoke.mjs"], {
  cwd: consumer,
  stdio: "inherit",
});
writeFileSync(
  join(consumer, "client.ts"),
  `
import {createReverseGeocoder, type MutableReverseSummary} from "@soratochi/jrevgeobin"
declare const bytes: ArrayBuffer
const geo=createReverseGeocoder(bytes,{verifyChecksum:true})
const {candidates,...out}=geo.lookup(35,139)
const result:MutableReverseSummary=geo.lookupInto(35,139,out)
// @ts-expect-error internal option
geo.lookup(35,139,{maxFastRingCap:3})
// @ts-expect-error no internal class export
import {Search} from "@soratochi/jrevgeobin"
`,
);
writeFileSync(
  join(consumer, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: {
      types: [],
      strict: true,
      noEmit: true,
      module: "NodeNext",
      target: "ES2023",
      lib: ["ES2023"],
    },
  }),
);
execFileSync(process.execPath, [resolve("node_modules/typescript/bin/tsc")], {
  cwd: consumer,
  stdio: "inherit",
});
worker("installed", join(root, "dist"));
mkdirSync("reports", { recursive: true });
const metrics = {
  date: new Date().toISOString(),
  node: process.version,
  npm: npm(["--version"]).trim(),
  workerd: execFileSync(workerd, ["--version"], { encoding: "utf8" }).trim(),
  sources: source.files.length,
  hashes,
  dryRun: dry,
  pack: actual,
  archive: rel(archive),
  sha256: hash(archive),
  checks: {
    nodeBuild: true,
    nodeInstalled: true,
    workerdBuild: true,
    workerdInstalled: true,
    types: true,
    exactAllowlist: true,
    offlineInstall: true,
    crc: true,
  },
};
writeFileSync(
  "reports/phase-g-pack.json",
  JSON.stringify(metrics, null, 2) + "\n",
);
console.log(
  metrics.archive,
  metrics.sha256,
  allowed.length,
  "files",
  actual.size,
  "bytes",
);
