import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { crc32 } from "node:zlib";
import { load } from "../../src/core/loader.js";
import { build } from "../../src/poc/build-temp-bin.js";

function sha(a: Uint8Array | Uint16Array | Float64Array) {
  return createHash("sha256").update(a).digest("hex");
}

test(
  "national 20261212 writer matches the independent Phase A binary fingerprint",
  { skip: !existsSync("data/points.json") && "data/points.json not found" },
  () => {
    const { bytes } = build(
      JSON.parse(readFileSync("data/points.json", "utf8")),
    );
    assert.equal(
      sha(bytes),
      "326594b6ab33e99bc1e968f570b5b68e6dd87726d6990904d4017f42020c7cf5",
    );
    const db = load(bytes, { verifyChecksum: true });
    assert.equal(db.blocks.length, 423);
    assert.equal(db.metadata.pointCount, 183387);
    const v = new DataView(bytes.buffer);
    const copy = bytes.slice();
    copy.fill(0, 28, 32);
    assert.equal(v.getUint32(28, true), crc32(copy));
    const ids = [
      0x100, 0x200, 0x201, 0x202, 0x203, 0x204, 0x300, 0x301, 0x302, 0x400,
      0x401, 0x402, 0x403, 0x404, 0x405, 0x406, 0x500, 0x501, 0x502, 0x503,
      0x504, 0x600,
    ];
    const widths = [
      2, 4, 2, 2, 1, 1, 4, 2, 1, 2, 4, 4, 4, 4, 4, 2, 4, 4, 2, 4, 1, 1,
    ];
    let pos = 416;
    ids.forEach((id, i) => {
      const offset = 64 + 16 * i;
      assert.equal(v.getUint32(offset, true), id + (i < 20 ? 2 ** 31 : 0));
      assert.equal(v.getUint32(offset + 4, true), pos);
      const len = v.getUint32(offset + 8, true);
      assert.equal(len, v.getUint32(offset + 12, true) * widths[i]!);
      const end = pos + len;
      pos = 8 * Math.ceil(end / 8);
      assert(bytes.subarray(end, pos).every((b) => b === 0));
    });
    assert.equal(pos, bytes.length);
  },
);
