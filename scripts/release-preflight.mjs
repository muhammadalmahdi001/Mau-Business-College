#!/usr/bin/env node
// A21 (REL001/REL004) — run the static release checks in one go. Needs only node; the optional checks are skipped with a message when
// their script is missing. Usage: node scripts/release-preflight.mjs
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const backend = join(root, "backend");
const checks = [
  ["migrations match schema", ["node", "scripts/check-migrations.mjs"]],
  ["OpenAPI is fresh", ["node", "scripts/gen-openapi.mjs", "--check"]],
  ["route guards", ["node", "scripts/audit-routes.mjs"]],
  ["route ownership guards", ["node", "scripts/audit-routes.mjs", "--ownership"]],
];
let failed = 0;
for (const [name, [cmd, ...args]] of checks) {
  if (!existsSync(join(backend, args[0]))) {
    console.log(`SKIP  ${name} (${args[0]} not found)`);
    continue;
  }
  const r = spawnSync(cmd, args, { cwd: backend, encoding: "utf8" });
  const ok = r.status === 0;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) {
    failed++;
    console.log((r.stdout + r.stderr).split("\n").slice(-12).join("\n"));
  }
}
console.log(
  failed
    ? `\n${failed} check(s) failed — do not release.`
    : "\nAll static checks passed. CI, a backup and approved release notes are still required (docs/RELEASE_PROCESS.md).",
);
process.exit(failed ? 1 : 0);
