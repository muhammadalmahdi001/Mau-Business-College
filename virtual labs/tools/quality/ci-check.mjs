#!/usr/bin/env node
// INT-198: validates the CI definitions without running a CI service. For each command line in .github/workflows/*.yml and .gitlab-ci.yml:
// every `node <file>` target and every `npm run <script>` must exist in this repository, and the required gates must be present in both
// files. This proves the pipelines reference real things; it does NOT prove the pipelines run green on a CI host (that needs one).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = resolve(
  process.argv.includes("--root")
    ? process.argv[process.argv.indexOf("--root") + 1]
    : join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
);
export const REQUIRED = [
  "tools/quality/preservation-gate.mjs",
  "tools/quality/static-scan.mjs",
  "tools/quality/contracts.mjs",
  "tools/quality/docs-check.mjs",
  "tools/quality/sbom.mjs",
  "tests/run-all.mjs",
  "tools/release/build-release.mjs",
];
export function commands(text) {
  const out = [];
  for (const l of text.split("\n")) {
    const m = /^\s*-\s*(?:name:.*)?$/.test(l) ? null : /^\s*(?:-\s+)?(?:run:\s*|-\s+)(.+)$/.exec(l);
    if (
      m &&
      !/^(uses|with|name|if|needs|image|stage|rules|artifacts|stages|environment|env):/.test(m[1])
    )
      out.push(m[1].replace(/^\|\s*/, ""));
  }
  return out;
}
export function check(root = ROOT) {
  const files = [
      join(root, ".gitlab-ci.yml"),
      ...(existsSync(join(root, ".github/workflows"))
        ? readdirSync(join(root, ".github/workflows"))
            .filter((f) => f.endsWith(".yml"))
            .map((f) => join(root, ".github/workflows", f))
        : []),
    ].filter(existsSync),
    problems = [],
    scripts = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).scripts || {};
  if (files.length < 2)
    problems.push("both .github/workflows/ci.yml and .gitlab-ci.yml are expected");
  for (const f of files) {
    const text = readFileSync(f, "utf8"),
      name = f.replace(root + "/", "");
    for (const c of commands(text)) {
      for (const m of c.matchAll(/\bnode\s+(?!--)([^\s|;&]+\.mjs)/g))
        if (!existsSync(join(root, m[1])))
          problems.push(`${name}: runs a file that does not exist: ${m[1]}`);
      for (const m of c.matchAll(/\bnpm run ([\w:-]+)/g))
        if (!scripts[m[1]]) problems.push(`${name}: npm script "${m[1]}" does not exist`);
    }
    for (const r of REQUIRED)
      if (!text.includes(r)) problems.push(`${name}: required step missing: ${r}`);
  }
  return {
    ok: problems.length === 0,
    files: files.map((f) => f.replace(root + "/", "")),
    problems,
  };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = check();
  for (const p of r.problems) console.log("PROBLEM " + p);
  console.log(`ci check: ${r.files.join(", ")}: ${r.problems.length} problems`);
  process.exit(r.ok ? 0 : 1);
}
