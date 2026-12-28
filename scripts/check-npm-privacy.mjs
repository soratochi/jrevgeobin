import fs from "node:fs";
import http from "node:http";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import assert from "node:assert/strict";
const audit = JSON.parse(fs.readFileSync("reports/phase-g-pack.json"));
const version = audit.pack.version;
const name = audit.pack.name;
function check(value) {
  const text = JSON.stringify(value);
  assert(
    !/file:|\b[a-z]:[\\/]|\/Users\/|\/home\/|\.gemini|\.codex|scratch[\\/]|@users\.noreply|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(
      text,
    ),
    "path or email detected",
  );
  for (const word of [
    process.env.USERNAME,
    ...(process.env.PRIVACY_TERMS || "").split(","),
  ])
    if (word)
      assert(
        !text.toLowerCase().includes(word.toLowerCase()),
        "private identity detected",
      );
}
function archive(bytes) {
  assert.equal(createHash("sha256").update(bytes).digest("hex"), audit.sha256);
  check(gunzipSync(bytes).toString());
}
function manifest(d) {
  assert.equal(d["dist-tags"].latest, version);
  const v = d.versions[version];
  assert(!v._resolved && !v._from && !v.author && !v.contributors);
  assert.equal(v.dist.integrity, audit.pack.integrity);
  check(d);
}
if (process.argv.includes("--public")) {
  const url =
    "https://registry.npmjs.org/" + encodeURIComponent(name);
  for (const suffix of ["", "/latest", "/" + encodeURIComponent(version)]) {
    const r = await fetch(url + suffix);
    assert.equal(r.status, 200);
    const d = await r.json();
    const sanitized = JSON.parse(
      JSON.stringify(d, (k, v) => {
        if (k === "email") {
          assert(
            /^(contact|support|info|npm|admin|dev|project|github|office|hello|noreply|webmaster|package|release|service|manager|soratochi)@soratochi[.][a-z.]+$/i.test(
              v,
            ),
            "unexpected public email",
          );
          return "[role]";
        }
        return v;
      }),
    );
    if (!suffix) {
      assert(!d.versions["0.1.0"]);
      manifest(sanitized);
      const tar = await fetch(d.versions[version].dist.tarball);
      assert.equal(tar.status, 200);
      archive(Buffer.from(await tar.arrayBuffer()));
    } else {
      assert.equal(d.version, version);
      check(sanitized);
    }
    console.log(suffix || "root", "OK");
  }
} else {
  const cwd = fs.mkdtempSync("data/phase-g/publish-");
  for (const { path } of audit.pack.files) {
    fs.mkdirSync(cwd + "/" + path.split("/").slice(0, -1).join("/"), {
      recursive: true,
    });
    fs.copyFileSync(path, cwd + "/" + path);
  }
  let body;
  const server = http.createServer(async (req, res) => {
    if (req.method !== "PUT") {
      res.writeHead(404);
      res.end("{}");
      return;
    }
    const chunks = [];
    for await (const part of req) chunks.push(part);
    body = JSON.parse(Buffer.concat(chunks));
    res.writeHead(201);
    res.end('{"ok":true}');
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const host = "127.0.0.1:" + server.address().port;
  const config = process.cwd() + "/" + cwd + "-mock.npmrc";
  fs.writeFileSync(config, "//" + host + "/:_authToken=local-test-only\n");
  try {
    const child = spawn(
      process.execPath,
      [
        process.env.npm_execpath,
        "publish",
        ".",
        "--registry=http://" + host + "/",
        "--userconfig=" + config,
        "--ignore-scripts",
        "--access=public",
        "--fetch-retries=0",
      ],
      { cwd, stdio: "inherit" },
    );
    assert.equal(await new Promise((ok) => child.on("exit", ok)), 0);
    const { _attachments, ...data } = body;
    archive(Buffer.from(Object.values(_attachments)[0].data, "base64"));
    manifest(data);
    console.log("Verified local request and exact tarball", cwd);
  } finally {
    server.close();
  }
}


