import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REPORT_TEMPLATES, templateById, lastGenerated } from "../src/lib/regulatory-templates.ts";

const routeSrc = readFileSync(
  new URL("../src/routes/regulatory-reports.ts", import.meta.url),
  "utf8",
);

test("each template points at a real endpoint and its columns appear in the route", () => {
  for (const t of REPORT_TEMPLATES) {
    const sub = t.path.replace("/regulatory-reports", "");
    assert.ok(routeSrc.includes(`"${sub}"`), `route ${sub} missing`);
    for (const f of t.fields)
      assert.ok(routeSrc.includes(`${f}:`), `${t.id}: column ${f} not written by the route`);
    assert.ok(routeSrc.includes(`"${t.reportType}"`), `${t.id}: reportType not logged`);
  }
});
test("template ids are unique and lookup works", () => {
  assert.equal(new Set(REPORT_TEMPLATES.map((t) => t.id)).size, REPORT_TEMPLATES.length);
  assert.equal(templateById("knqa-qualification-outcomes")?.regulator, "KNQA");
  assert.equal(templateById("nope"), null);
});
test("lastGenerated picks the newest batch per template regardless of order", () => {
  const out = lastGenerated([
    {
      regulator: "TVETA",
      reportType: "trainer_credentials",
      createdAt: "2026-01-01T00:00:00Z",
      recordCount: 3,
    },
    {
      regulator: "TVETA",
      reportType: "trainer_credentials",
      createdAt: "2026-03-01T00:00:00Z",
      recordCount: 9,
    },
    { regulator: "KNQA", reportType: "other", createdAt: "2026-05-01T00:00:00Z", recordCount: 1 },
  ]);
  assert.equal(out["tveta-trainer-credentials"].recordCount, 9);
  assert.equal(out["knqa-qualification-outcomes"], undefined);
});
