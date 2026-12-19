// Generates docs/VTL_FEATURE_CATALOGUE.csv. Status is derived from evidence, never asserted:
//   VERIFIED_BUILT            = default run passes AND a dedicated test file references the feature ID
//   IMPLEMENTED_DEFAULT_RUN   = default run passes, no dedicated assertion yet
import fs from "node:fs";
import { loadRegistry } from "../core/registry.mjs";
import { Store } from "../core/store.mjs";
import { makeCtx, coerce } from "../core/app.mjs";
const reg = await loadRegistry(),
  st = new Store(fs.mkdtempSync("/tmp/vtl-cat-")),
  tests = fs
    .readdirSync("tests")
    .filter((f) => f.endsWith(".test.mjs") && f !== "registry.test.mjs")
    .map((f) => fs.readFileSync("tests/" + f, "utf8"))
    .join("\n");
const q = (s) => `"${String(s).replace(/"/g, '""')}"`,
  rows = [
    [
      "feature_id",
      "lab",
      "title",
      "actor",
      "stateful",
      "implementation_status",
      "default_run",
      "dedicated_test",
      "mapped_official_units",
      "unit_mapping_status",
      "summary",
    ],
  ];
for (const s of [...reg.values()].sort((a, b) =>
  a.id.localeCompare(b.id, "en", { numeric: true }),
)) {
  let ok = "PASS";
  try {
    await s.run(
      coerce(s, {}),
      makeCtx(st, reg, { id: "student1", role: s.actor === "student" ? "student" : "trainer" }),
    );
  } catch (e) {
    ok = "FAIL: " + e.message;
  }
  const t = tests.includes(s.id);
  rows.push(
    [
      s.id,
      s.lab,
      s.title,
      s.actor,
      s.stateful,
      ok !== "PASS" ? "BROKEN" : t ? "VERIFIED_BUILT" : "IMPLEMENTED_DEFAULT_RUN",
      ok,
      t,
      "",
      "UNMAPPED_PENDING_CDACC_PDF",
      s.summary,
    ].map(q),
  );
}
fs.writeFileSync("docs/VTL_FEATURE_CATALOGUE.csv", rows.map((r) => r.join(",")).join("\n") + "\n");
fs.writeFileSync(
  "docs/VTL_UNIT_TO_FEATURE_TRACEABILITY.csv",
  "unit_code,unit_title,programme,level,credit_factor,practical_outcome,feature_ids,assessment_route,physical_or_workplace_required,status\n",
);
const by = {};
rows.slice(1).forEach((r) => {
  const k = r[1].replace(/"/g, "");
  by[k] = (by[k] || 0) + 1;
});
const v = rows.filter((r) => r[5] === '"VERIFIED_BUILT"').length;
console.log(`catalogue: ${rows.length - 1} features, ${v} VERIFIED_BUILT`, by);
