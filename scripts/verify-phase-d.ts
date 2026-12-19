import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { brotliDecompressSync } from "node:zlib";
import assert from "node:assert/strict";

type Sample = {
  pointCount: number;
  heapUsed: number;
  arrayBuffers: number;
  load: number;
  expand: number;
  afterWideArrayBuffers?: number;
};
const cold = fileURLToPath(new URL("./cold.js", import.meta.url));
const compressed = fs.readFileSync("data/jrev.bin.br");
const sha256 = createHash("sha256")
  .update(brotliDecompressSync(compressed))
  .digest("hex");
assert.equal(
  sha256,
  "326594b6ab33e99bc1e968f570b5b68e6dd87726d6990904d4017f42020c7cf5",
);
const before: Sample[] = fs
  .readFileSync("reports/phase-d-before.jsonl", "utf8")
  .trim()
  .split(/\r?\n/)
  .map((s) => JSON.parse(s));
function measure(mode: string): Sample[] {
  return Array.from({ length: 3 }, () =>
    JSON.parse(
      execFileSync(process.execPath, ["--expose-gc", cold, mode, "wide"], {
        encoding: "utf8",
      }),
    ),
  );
}
const after = measure("default"),
  crc = measure("crc");
for (const s of [...before, ...after, ...crc])
  assert.equal(s.pointCount, 183387);
const median = (samples: Sample[]) =>
  samples.map((s) => s.arrayBuffers).sort((a, b) => a - b)[1]!;
const prior = median(before),
  current = median(after);
const summary = {
  prior,
  current,
  savedBytes: prior - current,
  reductionPercent: (100 * (prior - current)) / prior,
};
assert(current > 0 && current < 65536, "unexpected national scratch size");
for (const s of [...after, ...crc])
  assert(s.afterWideArrayBuffers! < 65536, "wide margin grew buffers");
const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
assert.deepEqual(pkg.dependencies, {});
const api = await import(String(pkg.name));
assert.deepEqual(Object.keys(api).sort(), [
  "createReverseGeocoder",
  "formatMachiazaId",
]);
await assert.rejects(import(pkg.name + "/dist/core/search.js"), {
  code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
});
for (const f of [
  "src/index.ts",
  ...fs
    .readdirSync("src/core")
    .filter((s) => s.endsWith(".ts"))
    .map((s) => "src/core/" + s),
]) {
  const source = fs.readFileSync(f, "utf8");
  assert(!source.includes("node:"), f);
  assert(!/from\s*["'](?!\.\/)/.test(source), f);
}
fs.writeFileSync(
  "reports/phase-d-memory.json",
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      sha256,
      before,
      after,
      crc,
      summary,
    },
    null,
    2,
  ) + "\n",
);
console.log(summary);
