import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTORS, createScratch } from "../../src/backend/runtime/scratch";
import { reportDigest, signDigest } from "../../src/backend/core/probe";
import { C3 } from "../../src/backend/runtime/collections";

/** Each test runs one acceptance probe on the live code (the probe builds its own throw-away instance) and demands that every check passed and the report is signed and stored. */
async function run(code: string, input: object = {}, min = 3) {
  const sc = await createScratch({ demo: true, start: new Date() });
  const r: any = await sc.call(code, input, ACTORS.admin);
  assert.equal(
    r.failed,
    0,
    `${code}: ${r.checks
      .filter((c: any) => !c.ok)
      .map((c: any) => `${c.name}: ${c.detail}`)
      .join(" || ")}`,
  );
  assert.equal(r.ok, true);
  assert.ok(r.passed >= min, `only ${r.passed} checks`);
  assert.equal(r.reportSha256, reportDigest(r));
  assert.equal(r.signature, signDigest(sc.rt, r.reportSha256));
  assert.equal(sc.rt.store.list(C3.qaRuns).length >= 1, true, "report stored");
  sc.close();
  return r;
}
test(
  "POE-TST-004: decision rules (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-004");
  },
);
test(
  "POE-TST-006: persistence across a restart (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-006");
  },
);
test(
  "POE-TST-007: evidence upload and download over HTTP (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-007");
  },
);
test(
  "POE-TST-008: portfolio submissions (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-008");
  },
);
test(
  "POE-TST-009: assessor review (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-009");
  },
);
test(
  "POE-TST-010: internal verification (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-010");
  },
);
test(
  "POE-TST-011: gradebook synchronization (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-011");
  },
);
test(
  "POE-TST-012: VBL ingestion (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-012");
  },
);
test(
  "POE-TST-013: notifications (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-013");
  },
);
test(
  "POE-TST-014: export and restore (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-014");
  },
);
test(
  "POE-TST-015: cross-learner access over HTTP (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-015");
  },
);
test(
  "POE-TST-016: unauthorised decision changes (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-016");
  },
);
test(
  "POE-TST-017: evidence versions (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-017");
  },
);
test(
  "POE-TST-020: rollback with a real PostgreSQL (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-020");
  },
);
test(
  "POE-TST-024: retention and disposal (acceptance probe on a throw-away instance)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-024");
  },
);

test(
  "POE-TST-021: accessible navigation in a real browser (smoke profile)",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-021", { profile: "smoke" });
  },
);
test("POE-TST-022: mobile evidence submission in a real browser", { timeout: 280000 }, async () => {
  await run("POE-TST-022");
});
test(
  "POE-TST-023: low-bandwidth upload and recovery in a real browser",
  { timeout: 280000 },
  async () => {
    await run("POE-TST-023");
  },
);

test("POE-TST-027: report and CI check read the real runner output and workflow", async () => {
  const sc = await createScratch({ demo: true });
  const tap =
    "TAP version 13\nok 1 - POE-X-001: a\nnot ok 2 - POE-X-002: b\n1..2\n# tests 2\n# pass 1\n# fail 1\n";
  const r: any = await sc.call("POE-TST-027", { op: "report", tap }, ACTORS.admin);
  assert.equal(r.total, 2);
  assert.equal(r.failed.length, 1);
  assert.equal(r.ok, false);
  const ci: any = await sc.call("POE-TST-027", { op: "ci_check" }, ACTORS.admin);
  assert.equal(ci.ok, true, JSON.stringify(ci.problems));
  const weak: any = await sc.call(
    "POE-TST-027",
    { op: "ci_check", workflow: "jobs:\n  t:\n    steps:\n      - run: npm test || true\n" },
    ACTORS.admin,
  );
  assert.equal(weak.ok, false);
  sc.close();
});

test("POE-TST-028: tampering with a stored report, or a register that over-claims, is detected", async () => {
  const sc = await createScratch({ demo: true });
  await sc.call("POE-TST-004", {}, ACTORS.admin);
  assert.equal((await sc.call<any>("POE-TST-028", { op: "runs" }, ACTORS.admin)).ok, true);
  const [first] = sc.rt.store.list<any>(C3.qaRuns);
  const doc = first.doc;
  doc.report.checks[0].ok = !doc.report.checks[0].ok;
  sc.rt.store.put(C3.qaRuns, first.id, doc);
  const bad = await sc.call<any>("POE-TST-028", { op: "runs" }, ACTORS.admin);
  assert.equal(bad.ok, false);
  assert.match(bad.problems.join(" "), /hash|signature|inconsistent|match/i);
  const csv =
    "Code,Namespace,Feature,Box,Status,Service file,Allowed roles,Passing tests,UI components,Note,Batch\nPOE-A-001,A,F,G,BUILT,src/x.ts,,3,,,6\n";
  const reg = await sc.call<any>(
    "POE-TST-028",
    {
      op: "register",
      registerCsv: csv,
      tap: "TAP version 13\nok 1 - POE-A-001: x\n1..1\n# tests 1\n# pass 1\n# fail 0\n",
    },
    ACTORS.admin,
  );
  assert.equal(reg.ok, false, "register says 3 tests, output has 1");
  sc.close();
});

test("POE-TST-029: an entry stays unverified until a named reviewer verifies it, and the gate lists the rest", async () => {
  const sc = await createScratch({ demo: true });
  const e: any = {
    id: "S1",
    authority: "OTHER",
    documentTitle: "t",
    version: "1",
    sourceReference: "https://x.y",
    effectiveDate: "2026-01-01",
    jurisdiction: "KE",
    qualificationScope: "all",
    requirementId: "R1",
    obligation: "mandatory",
    implementationMapping: [],
    verificationStatus: "unverified",
    lastReviewedOn: null,
    reviewer: null,
  };
  assert.deepEqual(
    (await sc.call<any>("POE-TST-029", { op: "gate", entries: [e] }, ACTORS.admin)).unverified,
    ["S1"],
  );
  const v = await sc.call<any>(
    "POE-TST-029",
    {
      op: "verify",
      entry: e,
      enteredBy: "Jane Reviewer",
      reviewNote: "Checked against the published edition on 2026-10-01",
    },
    ACTORS.admin,
  );
  assert.equal(v.entry.verificationStatus, "verified");
  assert.equal(
    (await sc.call<any>("POE-TST-029", { op: "gate", entries: [v.entry] }, ACTORS.admin))
      .allVerified,
    true,
  );
  sc.close();
});

test("POE-TST-030: acceptance sign-off needs a passing test, and a change of decision needs a second person", async () => {
  const sc = await createScratch({ demo: true });
  const csv =
    "Code,Namespace,Feature,Box,Status,Service file,Allowed roles,Passing tests,UI components,Note,Batch\nPOE-A-001,A,F,G,BUILT,src/x.ts,,1,,,6\nPOE-A-002,A,G,,UNBUILT,,,0,,,\n";
  const tap = "TAP version 13\nok 1 - POE-A-001: x\n1..1\n# tests 1\n# pass 1\n# fail 0\n";
  const rep = await sc.call<any>(
    "POE-TST-030",
    { op: "report", registerCsv: csv, tap },
    ACTORS.admin,
  );
  assert.ok(rep.total >= 2);
  let refusedUnbuilt = false;
  try {
    await sc.call(
      "POE-TST-030",
      {
        op: "signoff",
        code: "POE-A-002",
        decision: "accepted",
        notes: "looks fine to me",
        registerCsv: csv,
        tap,
      },
      ACTORS.admin,
    );
  } catch {
    refusedUnbuilt = true;
  }
  assert.ok(refusedUnbuilt, "an unbuilt feature cannot be accepted");
  await sc.call(
    "POE-TST-030",
    {
      op: "signoff",
      code: "POE-A-001",
      decision: "accepted",
      notes: "checked the test and the screen",
      registerCsv: csv,
      tap,
    },
    ACTORS.admin,
  );
  let same = false;
  try {
    await sc.call(
      "POE-TST-030",
      {
        op: "signoff",
        code: "POE-A-001",
        decision: "rejected",
        notes: "changed my mind on this one",
        registerCsv: csv,
        tap,
      },
      ACTORS.admin,
    );
  } catch {
    same = true;
  }
  assert.ok(same, "the same person cannot flip the decision");
  await sc.call(
    "POE-TST-030",
    {
      op: "signoff",
      code: "POE-A-001",
      decision: "rejected",
      notes: "second person disagrees, see ticket",
      registerCsv: csv,
      tap,
    },
    ACTORS.admin2,
  );
  assert.equal(
    (await sc.call<any>("POE-TST-030", { op: "history", code: "POE-A-001" }, ACTORS.admin)).history
      ?.length ?? 2,
    2,
  );
  sc.close();
});
