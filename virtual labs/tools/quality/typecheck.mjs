#!/usr/bin/env node
// @ts-check
// INT-201 (PRD-QLT-09): type check (TypeScript's checkJs over JSDoc/inferred types, no code is compiled or changed) for the modules added in
// batch 2 and the utilities they share. Needs a `tsc` and the @types/node package; when either is missing it says "not executed" and exits 3,
// so the register can never claim a check that did not run. Locations are searched, or given by MAU_TSC and MAU_TYPES_PATH.
//   node tools/quality/typecheck.mjs
import { existsSync, mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  H = process.env.HOME || "";
export function locate() {
  const onPath = (process.env.PATH || "").split(":").map((d) => join(d, "tsc")),
    tsc = [
      process.env.MAU_TSC,
      ...onPath,
      join(ROOT, "node_modules/.bin/tsc"),
      join(H, ".npm-global/bin/tsc"),
      "/usr/local/bin/tsc",
      "/usr/bin/tsc",
    ].find((p) => p && existsSync(p));
  const types = [
    process.env.MAU_TYPES_PATH,
    join(ROOT, "node_modules/@types"),
    "/opt/npm-tools/node_modules/@types",
    "/usr/lib/node_modules/@types",
    join(H, ".npm-global/lib/node_modules/@types"),
  ].find((p) => p && existsSync(join(p, "node", "index.d.ts")));
  return { tsc, types };
}
export function run() {
  const { tsc, types } = locate();
  if (!tsc || !types)
    return {
      executed: false,
      reason: `${!tsc ? "tsc not found" : ""}${!tsc && !types ? " and " : ""}${!types ? "@types/node not found" : ""} (set MAU_TSC / MAU_TYPES_PATH)`,
    };
  const base = JSON.parse(readFileSync(join(ROOT, "tsconfig.check.json"), "utf8")),
    dir = mkdtempSync(join(tmpdir(), "tsc-")),
    cfg = join(dir, "tsconfig.json");
  writeFileSync(
    cfg,
    JSON.stringify({
      ...base,
      compilerOptions: { ...base.compilerOptions, typeRoots: [types] },
      include: base.include.map((p) => join(ROOT, p)),
    }),
  );
  const r = spawnSync(tsc, ["-p", cfg], { encoding: "utf8" }),
    lines = (r.stdout + r.stderr).split("\n").filter((l) => /error TS/.test(l));
  return {
    executed: true,
    ok: r.status === 0,
    errors: lines.length,
    sample: lines.slice(0, 25),
    tsc,
    types,
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = run();
  if (!r.executed) {
    console.log(`type check NOT EXECUTED: ${r.reason}`);
    process.exit(3);
  }
  for (const l of r.sample) console.log(l.replace(ROOT + "/", ""));
  console.log(`type check: ${r.errors} error(s)`);
  process.exit(r.ok ? 0 : 1);
}
