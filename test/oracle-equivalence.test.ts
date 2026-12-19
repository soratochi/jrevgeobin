import test from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/poc/check.js";
test("all oracle workloads on both APIs", async () => {
  const result = await run();
  console.log("oracle", JSON.stringify(result));
  assert.equal(result.queries, 3952688);
  assert.equal(result.counts.synthetic, 200);
  assert.equal(result.falseConfirmed, 0);
  assert.equal(result.mismatches, 0);
  assert(result.ward && result.parent);
});
