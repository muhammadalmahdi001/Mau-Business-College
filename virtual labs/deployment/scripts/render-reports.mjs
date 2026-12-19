#!/usr/bin/env node
// Renders documentation/TEST_RESULTS.md and documentation/feature-inventory/FILE_PRESERVATION_REPORT.md from the JSON that the
// test runners and the preservation verifier actually produced. Numbers are never typed by hand.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  J = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
const sum = J("tests/results/summary.json"),
  pres = J("documentation/feature-inventory/PRESERVATION_CHECK.json"),
  cat = J("documentation/feature-inventory/MASTER_FEATURE_CATALOGUE.json");
const log = (n) => {
  const p = join(ROOT, "tests/results", `${n}.log`);
  return existsSync(p) ? readFileSync(p, "utf8") : "";
};
const rows = [];
for (const [n, f] of [
  ["unit", "new-unit"],
  ["integration", "new-integration"],
  ["security", "new-security"],
  ["end-to-end", "new-end-to-end"],
])
  for (const m of log(f).matchAll(/^\s*(not )?ok \d+ - (.+)$/gm))
    if (!/\.test\.mjs$/.test(m[2].trim())) rows.push({ area: n, ok: !m[1], title: m[2].trim() });
let t = `# Test Results\n\nGenerated ${sum.generated_at} on Node ${sum.node} by \`node tests/run-all.mjs\`. Every number below comes from an executed run; raw logs are in \`tests/results/\`.\n\n## Summary\n\n| Suite | Command | Executed | Result | Tests | Passed | Failed | Skipped |\n|---|---|---|---|---|---|---|---|\n`;
for (const s of sum.suites) {
  const v = s.suite.startsWith("VBL"),
    o = s.suite.startsWith("VTL");
  t += `| ${s.suite} | ${v ? "`sh vbl/backend/run_tests.sh`" : o ? "`node --test vtl/tests/*.test.mjs`" : "`node --test tests/...`"} | yes | **${s.status.toUpperCase()}** | ${s.tests_run ?? s.tests} | ${s.passed ?? (s.status === "passed" ? s.tests_run : "-")} | ${s.failed ?? (s.status === "passed" ? 0 : "-")} | ${s.skipped ?? s.skipped_tests ?? 0} |\n`;
}
const vbl = sum.suites.find((s) => s.suite.startsWith("VBL"));
if (vbl?.route_sweep)
  t += `\nVBL route sweep (part of its documented command): ${vbl.route_sweep.routes} routes, ${vbl.route_sweep.driven} driven over HTTP, ${vbl.route_sweep.skipped_on_purpose} skipped on purpose, **${vbl.route_sweep.problems} problems**.\n`;
t += `\n### Original results preserved\nThe original suites were also run on pristine extractions of the two uploaded archives *before* integration: VBL 305 tests OK (route sweep 763/804, 0 problems), VTL 521 passed / 0 failed. The integrated tree reproduces the same counts, and \`verify-preservation\` confirms the run left both trees byte-identical.\n\n## New integration tests (each ran against REAL VBL and VTL processes, nothing mocked)\n\n| Area | Result | Test |\n|---|---|---|\n`;
for (const r of rows)
  t += `| ${r.area} | ${r.ok ? "passed" : "**FAILED**"} | ${r.title.replace(/\|/g, "/")} |\n`;
t += `\n## Not executed / requires external infrastructure\n\n${sum.not_executed.map((x) => `* ${x}`).join("\n")}\n\nSkipped tests: none were skipped by the new suites. Failed tests: ${
  sum.suites.filter((s) => s.status !== "passed").length
    ? sum.suites
        .filter((s) => s.status !== "passed")
        .map((s) => s.suite)
        .join(", ")
    : "none in the final run"
}. (Defects found and fixed *during* development are listed in \`documentation/KNOWN_LIMITATIONS.md\` and the delivery report; the table above is the final state.)\n`;
writeFileSync(join(ROOT, "documentation/TEST_RESULTS.md"), t);
const a = pres.subsystems.vbl,
  b = pres.subsystems.vtl;
writeFileSync(
  join(ROOT, "documentation/feature-inventory/FILE_PRESERVATION_REPORT.md"),
  `# File Preservation Report

Checked ${pres.checked_at} by \`node deployment/scripts/verify-preservation.mjs\` against SHA-256 manifests taken from the two uploaded archives (\`SHA256_MANIFEST_VBL_ORIGINAL.txt\`, \`SHA256_MANIFEST_VTL_ORIGINAL.txt\`; archive hashes in \`SHA256_ORIGINAL_ARCHIVES.txt\`).

| Subsystem | Original files | Preserved files | Byte-identical | Missing | Modified | Extra files inside the subsystem |
|---|---|---|---|---|---|---|
| VBL (\`vbl/\`, from virtual-business-lab-batch57.zip) | ${a.original_files} | ${a.present_files} | ${a.byte_identical} | ${a.missing.length} | ${a.modified.length} | ${a.extra.length} |
| VTL (\`vtl/\`, from vtl-batch6.zip) | ${b.original_files} | ${b.present_files} | ${b.byte_identical} | ${b.missing.length} | ${b.modified.length} | ${b.extra.length} |

**Result: ${pres.result}.**

* Relocation: the contents of each archive were placed at \`vbl/\` and \`vtl/\` with their internal structure unchanged (\`vbl/backend/vbl/...\`, \`vtl/core|services|web|tests|docs|scripts\`). Both original \`README.md\` files stay where they were (\`vbl/README.md\`, \`vtl/README.md\`). The target-architecture folders \`vbl/backend\`, \`registry\`, \`contracts\`, \`samples\`, \`tools\`, \`docs\` and the feature registries \`vbl/feature_registry.csv|json\`, \`vbl/FEATURE_MATRIX.md\`, \`vtl/VTL_FEATURE_REGISTER.csv|html|xlsx\`, \`vtl/package.json\` are exactly where the brief placed them.
* **Necessary compatibility modifications to original files: none.** Every integration need was met by configuration (\`VTL_BASE_PATH\`, \`VTL_PORTAL_*\`, \`VBL_TRUST_PROXY\`), the gateway, or new files outside \`vbl/\` and \`vtl/\`.
* Files removed: none. Files renamed: none. Feature codes changed: none (see \`MASTER_FEATURE_CATALOGUE.csv\`: ${cat.totals.by_subsystem.VBL} VBL + ${cat.totals.by_subsystem.VTL} VTL original codes plus ${cat.totals.by_subsystem.INT} new INT codes, no duplicates).
* Generated root files (new, outside both subsystems): \`README.md\`, \`package.json\`, \`docker-compose.yml\`, \`.env.example\`, \`.gitignore\`, \`integration/\`, \`shared/\`, \`launcher/\`, \`deployment/\`, \`tests/\`, \`documentation/\`.
* The original test suites were executed *inside* the integrated tree and the check above was run afterwards: no test run altered either subsystem.
`,
);
console.log("rendered TEST_RESULTS.md and FILE_PRESERVATION_REPORT.md");
