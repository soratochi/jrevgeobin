import { describe, it } from "node:test";
import assert from "node:assert/strict";

describe("smoke", () => {
  it("runs under Node.js 22+ with ESM", () => {
    const major = Number(process.versions.node.split(".")[0]);
    assert.ok(
      major >= 22,
      `Expected Node.js >= 22, got ${process.versions.node}`,
    );
  });
});
