import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { call, ctxFor, mkStore } from "./helpers.mjs";
const S = (st, id, role = "student") => ctxFor(st, id, role);
test("workspace isolation: learner cannot read another learner; trainer can; denial is audited", async () => {
  const st = mkStore();
  await call(
    "SIM-009",
    { action: "save", taskId: "t1", content: "hello world 1" },
    S(st, "student1"),
  );
  await assert.rejects(
    () => call("SIM-004", { learnerId: "student1" }, S(st, "student2")),
    (e) => e.status === 403,
  );
  const t = await call("SIM-004", { learnerId: "student1" }, S(st, "trainer1", "trainer"));
  assert.ok(t.count >= 1);
  assert.ok(st.auditTail(5).some((e) => e.action === "isolation.denied"));
});
test("SIM-009 autosave versions, dedupe, restore and reset keep history", async () => {
  const st = mkStore(),
    c = S(st, "student1");
  await call("SIM-009", { action: "save", content: "version one text" }, c);
  const dup = await call("SIM-009", { action: "save", content: "version one text" }, c);
  assert.equal(dup.saved, false);
  await call("SIM-009", { action: "save", content: "version two text" }, c);
  const r = await call("SIM-009", { action: "restore", version: 1 }, c);
  assert.equal(r.restoredAsVersion, 3);
  const reset = await call("SIM-009", { action: "reset", reason: "redo" }, c);
  assert.equal(reset.attempt, 2);
  assert.equal(reset.archived[0].versions, 3);
  const h = await call("SIM-009", { action: "history" }, c);
  assert.equal(h.versions.length, 0);
  assert.equal(h.archivedAttempts.length, 1);
});
test("SIM-003 event-sourced session: replay, checkpoint, corruption detected", async () => {
  const st = mkStore(),
    c = S(st, "student1");
  await call("SIM-003", { action: "start" }, c);
  await call(
    "SIM-003",
    { action: "apply", event: { op: "inc", path: "budget.spent", value: 1200 } },
    c,
  );
  await call("SIM-003", { action: "checkpoint" }, c);
  const r = await call(
    "SIM-003",
    { action: "apply", event: { op: "push", path: "log", value: "x" } },
    c,
  );
  assert.equal(r.state.budget.spent, 1200);
  const ok = await call("SIM-003", { action: "resume" }, c);
  assert.match(ok.verdict, /verified/);
  const ws = st.scope("ws:student1"),
    s = ws.get("svc:SIM-003:sess-1");
  s.events[0].value = 5;
  ws.put("svc:SIM-003:sess-1", s);
  const bad = await call("SIM-003", { action: "resume" }, c);
  assert.match(bad.verdict, /MISMATCH/);
});
test("EVL-004/007: submit, trainer feedback, resubmit, competent locks", async () => {
  const st = mkStore(),
    L = S(st, "student1"),
    T = S(st, "trainer1", "trainer");
  const a = await call("EVL-004", { action: "submit", content: "draft one of the report" }, L);
  assert.equal(a.version, 1);
  await assert.rejects(
    () => call("EVL-004", { action: "submit", content: "draft one of the report" }, L),
    /Identical/,
  );
  const q = await call("EVL-007", { action: "queue" }, T);
  assert.equal(q.tasks[0].awaitingReview, true);
  await call(
    "EVL-007",
    {
      action: "review",
      decision: "resubmit",
      comments: "Add the VLSM table and test output please.",
    },
    T,
  );
  const b = await call("EVL-004", { action: "submit", content: "draft two with VLSM table" }, L);
  assert.equal(b.version, 2);
  assert.equal(b.parentSha, a.sha);
  const d = await call("EVL-004", { action: "diff", vA: 1, vB: 2 }, L);
  assert.ok(d.added.length);
  await call(
    "EVL-007",
    {
      action: "review",
      version: 2,
      decision: "competent",
      comments: "Meets all criteria, well documented.",
    },
    T,
  );
  await assert.rejects(
    () => call("EVL-004", { action: "submit", content: "sneaky later edit here" }, L),
    (e) => e.status === 409,
  );
  await assert.rejects(
    () => call("EVL-007", { action: "queue" }, S(st, "student2")),
    (e) => e.status === 403,
  );
});
test("EVL-003 rubric versions are immutable and scoring uses the stated version", async () => {
  const st = mkStore(),
    T = S(st, "trainer1", "trainer");
  const v1 = await call("EVL-003", { action: "define" }, T);
  assert.equal(v1.version, 1);
  const v2 = await call("EVL-003", { action: "define", passMarkPct: 80 }, T);
  assert.equal(v2.version, 2);
  const s1 = await call(
    "EVL-003",
    { action: "score", version: 1, ratings: { c1: 4, c2: 4, c3: 0 } },
    T,
  );
  assert.equal(s1.outcome, "COMPETENT");
  const mp = await call(
    "EVL-003",
    { action: "score", version: 1, ratings: { c1: 4, c2: 1, c3: 4 } },
    T,
  );
  assert.equal(mp.outcome, "NOT YET COMPETENT");
  assert.match(mp.reason, /Must-pass/);
  const hi = await call(
    "EVL-003",
    { action: "score", version: 2, ratings: { c1: 4, c2: 4, c3: 0 } },
    T,
  );
  assert.equal(hi.outcome, "NOT YET COMPETENT");
  await assert.rejects(
    () => call("EVL-003", { action: "define" }, S(st, "student1")),
    (e) => e.status === 403,
  );
});
test("EVL-005 evidence: hash, type sniffing, PII, cross-learner duplicates", async () => {
  const st = mkStore();
  const a = await call("EVL-005", {}, S(st, "student1"));
  assert.equal(a.redactionRequired, true);
  assert.ok(a.piiFindings.some((p) => p.kind === "email"));
  assert.equal(a.duplicateOfOtherLearner, null);
  const b = await call("EVL-005", {}, S(st, "student2"));
  assert.match(b.duplicateOfOtherLearner, /1 other learner/);
  assert.ok(!JSON.stringify(b).includes("student1"));
  const png = await call(
    "EVL-005",
    {
      name: "x.txt",
      text: "",
      base64: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString("base64"),
    },
    S(st, "student1"),
  );
  assert.equal(png.detectedType, "PNG");
  assert.ok(png.extensionMismatch);
});
test("EVL-010 manifest signed; tampering with entries or signature is detected", async () => {
  const st = mkStore(),
    c = S(st, "student1");
  await call("EVL-005", {}, c);
  await call("EVL-004", { action: "submit", content: "report content text here" }, c);
  const m = (await call("EVL-010", { action: "export" }, c)).manifest;
  const ok = await call("EVL-010", { action: "verify", manifest: m }, c);
  assert.match(ok.verdict, /AUTHENTIC/);
  const forged = structuredClone(m);
  forged.entries[0].sha256 = "f".repeat(64);
  const bad = await call("EVL-010", { action: "verify", manifest: forged }, c);
  assert.match(bad.verdict, /FAILED/);
  assert.equal(bad.signatureValid, false);
});
test("EVL-011 audit chain verifies and a tampered copy is detected", async () => {
  const st = mkStore(),
    T = S(st, "trainer1", "trainer");
  st.audit("u", "a", "r", { x: 1 });
  st.audit("u", "b", "r", { x: 2 });
  assert.equal((await call("EVL-011", { action: "verify" }, T)).ok, true);
  const demo = await call("EVL-011", { action: "tamper-demo" }, T);
  assert.equal(demo.demoLogBefore.ok, true);
  assert.equal(demo.demoLogAfter.ok, false);
  assert.equal(demo.demoLogAfter.brokenAt, 3);
  const lines = fs.readFileSync(st.auditFile, "utf8").trim().split("\n");
  const e = JSON.parse(lines[0]);
  e.detail.x = 9;
  lines[0] = JSON.stringify(e);
  fs.writeFileSync(st.auditFile, lines.join("\n") + "\n");
  assert.equal(st.verifyAudit().ok, false);
});
test("EVL-015 handoff: idempotent, signed, acked, mismatch and conflict reconciled; never carries grades", async () => {
  const st = mkStore(),
    T = S(st, "trainer1", "trainer");
  const a = await call("EVL-015", {}, T);
  assert.equal(a.message.payload.registrarGradeOverwrite, false);
  const dup = await call("EVL-015", {}, T);
  assert.equal(dup.duplicate, true);
  const conflict = await call("EVL-015", { outcome: "NOT_YET_COMPETENT", scorePct: 40 }, T);
  assert.ok(conflict.warning);
  const ack = await call(
    "EVL-015",
    { action: "ack", messageId: a.message.id, portalHash: "wrong" },
    T,
  );
  assert.equal(ack.status, "MISMATCH");
  const ok = await call(
    "EVL-015",
    { action: "ack", messageId: a.message.id, portalHash: ack.expectedPayloadHash },
    T,
  );
  assert.equal(ok.status, "ACKNOWLEDGED");
  const r = await call("EVL-015", { action: "reconcile" }, T);
  assert.equal(r.integrity, "all signatures valid");
  assert.ok(r.conflicts.length === 1);
  await assert.rejects(
    () => call("EVL-015", {}, S(st, "student1")),
    (e) => e.status === 403,
  );
});
test("SIM-016 flags are stable per learner, role-allowlisted and reversible", async () => {
  const st = mkStore(),
    T = S(st, "trainer1", "trainer");
  await call("SIM-016", { action: "set", rolloutPct: 50, roles: ["admin"] }, T);
  const ids = Array.from({ length: 200 }, (_, k) => "user" + k);
  const on = [];
  for (const id of ids) on.push((await call("SIM-016", { action: "evaluate" }, S(st, id))).on);
  const frac = on.filter(Boolean).length / ids.length;
  assert.ok(frac > 0.35 && frac < 0.65, `rollout ${frac}`);
  const again = await call("SIM-016", { action: "evaluate" }, S(st, "user7"));
  assert.equal(again.on, on[7]);
  await call("SIM-016", { action: "set", enabled: 0 }, T);
  assert.equal((await call("SIM-016", { action: "evaluate" }, S(st, "user1"))).on, false);
  await assert.rejects(
    () => call("SIM-016", { action: "set" }, S(st, "user1")),
    (e) => e.status === 403,
  );
});
test("SIM-010 variants differ per learner, repeat per learner; students cannot request others", async () => {
  const st = mkStore();
  const a = await call("SIM-010", {}, S(st, "student1")),
    a2 = await call("SIM-010", {}, S(st, "student1")),
    b = await call("SIM-010", {}, S(st, "student2"));
  assert.deepEqual(a.variant, a2.variant);
  assert.notEqual(a.variantId, b.variantId);
  await assert.rejects(
    () => call("SIM-010", { learnerId: "student2" }, S(st, "student1")),
    (e) => e.status === 403,
  );
  const t = await call("SIM-010", { learnerId: "student2" }, S(st, "t", "trainer"));
  assert.deepEqual(t.variant, b.variant);
});
test("SIM-002 / SIM-007 seeded generators are reproducible; fault key sealed", async () => {
  const a = await call("SIM-002", { seed: "z" }),
    b = await call("SIM-002", { seed: "z" });
  assert.equal(a.datasetHash, b.datasetHash);
  const f = await call("SIM-007", {});
  assert.ok(f.faultsInjected >= 4);
  assert.equal(f.answerKey, undefined);
  await assert.rejects(
    () => call("SIM-007", { reveal: 1 }, S(mkStore(), "s", "student")),
    (e) => e.status === 403,
  );
});
test("EVL-020 coverage report refuses mappings to features that do not exist", async () => {
  const r = await call("EVL-020", {}, S(mkStore(), "t", "trainer"));
  const u1 = r.units[0];
  assert.equal(u1.outcomes[1].status, "PARTIAL");
  assert.deepEqual(u1.outcomes[1].brokenMappings, ["IPL-999"]);
  assert.equal(r.units[1].outcomes[1].status, "PHYSICAL_REQUIRED");
  assert.equal(r.units[2].unitStatus, "NOT_COVERED");
});
test("EVL-014 / EVL-017 moderation and duplicate detection", async () => {
  const m = await call("EVL-014");
  assert.ok(m.thirdMarkingRequired.includes("C03"));
  assert.ok(m.thirdMarkingRequired.includes("C06"));
  const d = await call("EVL-017");
  const types = d.findings.map((x) => x.type);
  for (const t of [
    "EXACT_DUPLICATE",
    "CONFLICTING_RESULTS",
    "INVALID_SCORE",
    "MISSING_ATTEMPT",
    "OUTCOME_SCORE_MISMATCH",
  ])
    assert.ok(types.includes(t), t);
  assert.equal(d.safeToSend, false);
});
