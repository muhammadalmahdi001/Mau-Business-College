// Writes every contract as <name>.schema.json next to this file (and into integration/api-contracts/v1).
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ALL } from "./definitions.mjs";
const here = dirname(fileURLToPath(import.meta.url)),
  out = join(here, "..", "..", "integration", "api-contracts", "v1");
mkdirSync(out, { recursive: true });
for (const [name, s] of Object.entries(ALL))
  writeFileSync(
    join(out, `${name}.schema.json`),
    JSON.stringify({ $schema: "http://json-schema.org/draft-07/schema#", ...s }, null, 2) + "\n",
  );
console.log(`wrote ${Object.keys(ALL).length} schemas to ${out}`);
