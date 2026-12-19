#!/usr/bin/env node
// @ts-check
// INT-195 (PRD-QLT-02): the pre-merge gate. Blocks any change that touches an ORIGINAL file under vbl/ or vtl/ unless it is explicitly
// approved (MAU_ORIGINAL_CHANGE_APPROVED=1 or --approved, which a CI job sets from a pull-request label), and independently checks the
// tree against the original manifests so a change that slipped in another way is still caught.
//   git diff --name-only origin/main... | node tools/quality/preservation-gate.mjs --changed -
//   node tools/quality/preservation-gate.mjs [--root DIR] [--changed FILE|-] [--approved] [--no-tree]
import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkRoot } from "./preservation-lib.mjs";
const argv = process.argv.slice(2),
  has = (f) => argv.includes(f),
  val = (f) => {
    const i = argv.indexOf(f);
    return i >= 0 ? argv[i + 1] : undefined;
  };
const root = resolve(val("--root") || join(dirname(fileURLToPath(import.meta.url)), "..", "..")),
  approved = has("--approved") || process.env.MAU_ORIGINAL_CHANGE_APPROVED === "1",
  problems = [];
const cf = val("--changed");
if (cf) {
  const files = readFileSync(cf === "-" ? 0 : cf, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean),
    hit = files.filter((f) => /^(vbl|vtl)\//.test(f.replace(/\\/g, "/")));
  if (hit.length && !approved)
    problems.push(
      `${hit.length} change(s) to original files without approval: ${hit.slice(0, 5).join(", ")}${hit.length > 5 ? " …" : ""}`,
    );
  else if (hit.length) console.log(`note: ${hit.length} original file(s) changed WITH approval`);
}
if (!has("--no-tree")) {
  const r = checkRoot(root);
  for (const [n, s] of Object.entries(r.subsystems))
    if (s.missing.length || s.modified.length) {
      if (approved)
        console.log(
          `note: ${n} differs from the original (${s.modified.length} modified, ${s.missing.length} missing) but the change is approved`,
        );
      else
        problems.push(
          `${n}: ${s.modified.length} modified, ${s.missing.length} missing original file(s), e.g. ${[...s.modified, ...s.missing][0]}`,
        );
    }
}
if (problems.length) {
  console.error("PRESERVATION GATE FAILED\n- " + problems.join("\n- "));
  process.exit(1);
}
console.log("preservation gate passed");
