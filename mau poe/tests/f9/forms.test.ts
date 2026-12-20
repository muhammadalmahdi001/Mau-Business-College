import { test } from "node:test";
import assert from "node:assert/strict";
import { PANELS } from "../../src/frontend/b5/panels/specs/registry";
import { coerce, initialValues } from "../../src/frontend/b5/kit/coerce";
import { ACTORS, createScratch } from "../../src/backend/runtime/scratch";

const panel = (code: string) => PANELS.find((p) => p.code === code)!;
/** What the Tools page does: take what the person typed, check it, shape the request, run the real service. */
async function submit(
  sc: any,
  code: string,
  typed: Record<string, string | boolean>,
  actor = ACTORS.admin,
): Promise<any> {
  const p = panel(code);
  const raw = { ...initialValues(p.fields), ...typed };
  const c = coerce(p, raw);
  assert.ok(c.ok, JSON.stringify(c.errors));
  return sc.call(code, c.value, actor);
}
const noJson = (code: string) =>
  assert.ok(!panel(code).fields.some((f) => f.type === "json"), `${code} has no JSON box`);

test("POE-F9-FORM-001: storage quotas are set from plain GB/MB boxes, blank boxes keep current values, and the result is exact", async () => {
  noJson("POE-STO-005");
  const sc = await createScratch({ demo: true, start: new Date() });
  try {
    const before: any = await submit(sc, "POE-STO-005", { op: "get" });
    const r: any = await submit(sc, "POE-STO-005", {
      op: "set",
      perPortfolioGb: "3",
      maxFileMb: "200",
      warnAtPct: "70",
    });
    const after: any = await submit(sc, "POE-STO-005", { op: "get" });
    const q = after.quotas ?? after;
    assert.equal(q.perPortfolioBytes, 3 * 1024 ** 3);
    assert.equal(q.maxFileBytes, 200 * 1024 ** 2);
    assert.equal(q.warnAtPct, 70);
    assert.equal(
      q.perLearnerBytes,
      (before.quotas ?? before).perLearnerBytes,
      "a blank box kept its value",
    );
    void r;
    const bad = coerce(panel("POE-STO-005"), {
      ...initialValues(panel("POE-STO-005").fields),
      op: "set",
      warnAtPct: "500",
    });
    assert.equal(bad.ok, false);
  } finally {
    sc.close();
  }
});

test("POE-F9-FORM-002: legal holds use a real choice for scope (the old box sent an object the service rejects)", async () => {
  noJson("POE-SEC-025");
  const sc = await createScratch({ demo: true, start: new Date() });
  try {
    const placed: any = await submit(sc, "POE-SEC-025", {
      op: "place",
      scope: "portfolio",
      targetId: "P1",
      reason: "Investigation",
      authority: "Registrar, ref 12/2026",
    });
    assert.ok(JSON.stringify(placed).includes("P1"));
    const list: any = await submit(sc, "POE-SEC-025", { op: "list" });
    assert.ok(JSON.stringify(list).includes("Investigation"));
    const may: any = await submit(sc, "POE-SEC-025", { op: "may_delete", portfolioId: "P1" });
    assert.match(JSON.stringify(may), /false|hold/i);
  } finally {
    sc.close();
  }
});

test("POE-F9-FORM-003: the retention schedule resolves from four date boxes and is set from a row of boxes per record class", async () => {
  noJson("POE-STO-015");
  const sc = await createScratch({ demo: true, start: new Date() });
  try {
    const set: any = await submit(sc, "POE-STO-015", {
      op: "set",
      evidenceYears: "10",
      evidenceStarts: "closure",
      evidenceAuthority: "Records Act s.12",
      decisionYears: "7",
      decisionStarts: "decision",
      decisionAuthority: "Awarding body rule 4",
    });
    assert.ok(set);
    const got: any = await submit(sc, "POE-STO-015", { op: "get" });
    const rules = JSON.stringify(got);
    assert.match(rules, /Records Act s\.12/);
    assert.match(rules, /Awarding body rule 4/);
    const res: any = await submit(sc, "POE-STO-015", {
      op: "resolve",
      recordClass: "evidence",
      closure: "2026-06-30",
    });
    assert.match(JSON.stringify(res), /2036-06-30/, "closure + 10 years");
  } finally {
    sc.close();
  }
});
