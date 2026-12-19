#!/usr/bin/env node
// @ts-check
// INT-194: contract compatibility gate.   node tools/quality/contracts.mjs check   (exit 1 on a breaking change to a v1 contract)
//                                         node tools/quality/contracts.mjs freeze  (re-snapshot, ONLY when a deliberate v2 decision is made)
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL } from "../../shared/schemas/definitions.mjs";
import { compareSets } from "../../shared/schemas/compat.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  FROZEN = join(ROOT, "shared/contracts/frozen-v1");
const strip = ({ $schema, ...s }) => s,
  frozen = Object.fromEntries(
    readdirSync(FROZEN)
      .filter((f) => f.endsWith(".schema.json"))
      .map((f) => [
        f.replace(".schema.json", ""),
        strip(JSON.parse(readFileSync(join(FROZEN, f), "utf8"))),
      ]),
  );
const cur = Object.fromEntries(
  Object.entries(ALL).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]),
);
if (process.argv[2] === "freeze") {
  for (const [n, s] of Object.entries(cur))
    writeFileSync(
      join(FROZEN, `${n}.schema.json`),
      JSON.stringify({ $schema: "http://json-schema.org/draft-07/schema#", ...s }, null, 2) + "\n",
    );
  console.log(`froze ${Object.keys(cur).length} contracts`);
} else {
  const r = compareSets(frozen, cur);
  console.log(
    `contracts: ${Object.keys(frozen).length} frozen, ${r.breaking.length} breaking, ${r.warnings.length} warnings, ${r.additive.length} additive`,
  );
  for (const b of r.breaking) console.log("BREAKING " + b);
  for (const w of r.warnings) console.log("warning  " + w);
  process.exit(r.compatible ? 0 : 1);
}
