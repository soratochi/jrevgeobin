import { parseArgs } from "node:util";
import { buildFromAbr } from "../src/builder/build.js";
const { values } = parseArgs({
  options: {
    input: { type: "string", default: "data/raw" },
    sources: { type: "string", default: "config/abr-20261212.json" },
    allowlist: { type: "string", default: "config/approved-collisions.json" },
    out: { type: "string", default: "data/phase-c" },
    partial: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});
if (values.help)
  console.log(
    "npm run builder -- [--input DIR] [--sources MANIFEST.json] [--allowlist FILE] [--out NEW_DIR] [--partial]",
  );
else console.log(JSON.stringify(buildFromAbr(values), null, 2));
