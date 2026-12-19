import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createServer } from "node:net";
import { setTimeout as pause } from "node:timers/promises";
import assert from "node:assert/strict";
import { createReverseGeocoder } from "../dist/index.js";
const require = createRequire(import.meta.url);
const deps = resolve(process.env.F_TOOLS ?? "../mlit-mcp-worker/node_modules");
const esbuild = require(deps + "/esbuild");
const exe =
  process.env.WORKERD ??
  deps + "/@cloudflare/workerd-windows-64/bin/workerd.exe";
const folder = resolve("data/phase-f");
const bytes = readFileSync("data/phase-c/jrev.bin");
const inputs = readFileSync(folder + "/mix.bin");
const q = new Float64Array(inputs.buffer, inputs.byteOffset, 200000);
const api = createReverseGeocoder(bytes, { verifyChecksum: true });
// Use exactly the same checksum and batch in all three runtimes.
function run(api, q, n) {
  let h = 0;
  for (let i = 0; i < n; i++) {
    const r = api.lookup(q[2 * i], q[2 * i + 1]);
    h = (Math.imul(31, h) + (r.machiazaId ?? 0) + r.status.length) | 0;
  }
  return h;
}
const expected = run(api, q, 100000);
const bundle =
  esbuild.buildSync({
    entryPoints: ["dist/index.js"],
    bundle: true,
    format: "iife",
    globalName: "lib",
    platform: "browser",
    write: false,
  }).outputFiles[0].text +
  "\n" +
  run.toString() +
  "\n";
const worker =
  bundle +
  `
import raw from "raw";
import mix from "mix";
const api=lib.createReverseGeocoder(raw,{verifyChecksum:true})
const q=new Float64Array(mix)
export default {fetch(req){return new Response(String(run(api,q,Number(new URL(req.url).pathname.slice(1)))))}}`;
writeFileSync(folder + "/worker.js", worker);
const server = createServer();
await new Promise((ok, fail) =>
  server.on("error", fail).listen(0, "127.0.0.1", ok),
);
const port = server.address().port;
await new Promise((ok) => server.close(ok));
writeFileSync(
  folder + "/local.capnp",
  `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
 services = [(name="main",worker=(
 compatibilityDate="2025-01-01",modules=[
 (name="main",esModule=embed "worker.js"),
 (name="raw",data=embed "../phase-c/jrev.bin"),
 (name="mix",data=embed "mix.bin")]))],
 sockets = [(name="http",address="127.0.0.1:${port}",http=(),service="main")]
);`,
);
const version = execFileSync(exe, ["--version"], { encoding: "utf8" }).trim();
const child = spawn(exe, ["serve", "local.capnp"], {
  cwd: folder,
  windowsHide: true,
  stdio: ["ignore", "ignore", "inherit"],
});
const median = (a) => a.slice().sort((a, b) => a - b)[2];
const workerd = { version, empty: [], batch: [] };
try {
  async function request(n) {
    const t = performance.now();
    const response = await fetch("http://127.0.0.1:" + port + "/" + n, {
      signal: AbortSignal.timeout(30000),
    });
    const checksum = Number(await response.text());
    const ms = performance.now() - t;
    assert.equal(checksum, n === 100000 ? expected : run(api, q, n));
    return ms;
  }
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw Error("workerd exit " + child.exitCode);
    try {
      await request(0);
      break;
    } catch {
      await pause(50);
    }
  }
  await request(10000);
  for (let j = 0; j < 5; j++) {
    workerd.empty.push(await request(0));
    workerd.batch.push(await request(100000));
  }
  workerd.us = median(workerd.batch) / 100;
} finally {
  child.kill();
}
const playwright = require(
  resolve(
    process.env.F_PLAYWRIGHT ??
      "../map-lib-benchmark/node_modules/playwright-core",
  ),
);
const results = { expected, esbuild: esbuild.version, workerd };
for (const name of ["chromium", "webkit"]) {
  const path =
    name === "chromium"
      ? (process.env.CHROME ??
        (process.env.ProgramFiles ? resolve(process.env.ProgramFiles, "Google/Chrome/Application/chrome.exe") : playwright.chromium.executablePath()))
      : playwright.webkit.executablePath();
  if (!existsSync(path)) {
    results[name] = { reason: "executable absent" };
    continue;
  }
  const browser = await playwright[name].launch({
    executablePath: path,
    headless: true,
  });
  try {
    const page = await browser.newPage();
    await page.route("http://localhost/**", (route) => {
      const url = new URL(route.request().url());
      return route.fulfill(
        url.pathname === "/"
          ? { contentType: "text/html", body: "<!doctype html>" }
          : {
              contentType: "application/octet-stream",
              body: url.pathname === "/mix" ? inputs : bytes,
            },
      );
    });
    await page.goto("http://localhost/");
    const source =
      bundle +
      `
 onmessage=({data:[raw,mix]})=>{
 const api=lib.createReverseGeocoder(raw,{verifyChecksum:true}),q=new Float64Array(mix)
 run(api,q,10000)
 const times=[],sums=[]
 for(let j=0;j<5;j++){
 const t=performance.now()
 sums.push(run(api,q,100000))
 times.push(performance.now()-t)
 }
 postMessage({times,sums})
 }`;
    const result = await page.evaluate(async (source) => {
      const buffers = await Promise.all(
        ["/raw", "/mix"].map((p) => fetch(p).then((r) => r.arrayBuffer())),
      );
      const worker = new Worker(
        URL.createObjectURL(new Blob([source], { type: "text/javascript" })),
      );
      return new Promise((resolve, reject) => {
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = (e) => reject(Error(e.message));
        worker.postMessage(buffers, buffers);
        setTimeout(() => reject(Error("timeout")), 60000);
      });
    }, source);
    assert(result.sums.every((x) => x === expected));
    results[name] = {
      version: browser.version(),
      batch: result.times,
      us: median(result.times) / 100,
    };
  } finally {
    await browser.close();
  }
}
console.log(JSON.stringify(results));
