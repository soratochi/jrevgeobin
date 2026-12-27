import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { run } from "../../src/poc/check.js";

test(
  "all oracle workloads on both APIs",
  { skip: !existsSync("data/points.json") && "data/points.json not found" },
  async () => {
    const result = await run();
    console.log("oracle", JSON.stringify(result));
    assert.equal(result.queries, 3952688);
    assert.equal(result.counts.synthetic, 200);
    assert.equal(result.falseConfirmed, 0);
    assert.equal(result.mismatches, 0);
    assert(result.ward && result.parent);
  },
);
