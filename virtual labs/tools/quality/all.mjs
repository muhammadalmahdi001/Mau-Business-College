#!/usr/bin/env node
// One command for every fast gate that needs no running labs: preservation, static scan, contracts, docs, SBOM audit, CI definitions, type check,
// personal-data inventory coverage. Prints one line per gate; exit 1 if any gate failed. A gate that cannot run says "not executed" (not "passed").
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  G = [
    ["preservation", "tools/quality/preservation-gate.mjs"],
    ["static scan", "tools/quality/static-scan.mjs"],
    ["contracts", "tools/quality/contracts.mjs", "check"],
    ["docs", "tools/quality/docs-check.mjs"],
    ["supply chain", "tools/quality/sbom.mjs"],
    ["CI definitions", "tools/quality/ci-check.mjs"],
    ["type check", "tools/quality/typecheck.mjs"],
    ["personal-data inventory", "tools/compliance/inventory.mjs"],
    ["attack surface", "tools/quality/attack-surface.mjs"],
  ];
let bad = 0;
for (const [name, ...a] of G) {
  const r = spawnSync(process.execPath, a, {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, MAU_LOG_QUIET: "1" },
    }),
    last = (
      r.stdout
        .trim()
        .split("\n")
        .filter((l) => !/^\{"ts"/.test(l))
        .pop() || ""
    ).slice(0, 110);
  const state = r.status === 0 ? "PASS" : r.status === 3 ? "NOT EXECUTED" : "FAIL";
  if (state === "FAIL") bad++;
  console.log(`${state.padEnd(13)} ${name.padEnd(24)} ${last}`);
}
process.exit(bad ? 1 : 0);
