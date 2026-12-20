import test from "node:test";
import assert from "node:assert/strict";
import {
  boot,
  tmpDir,
  ADMIN,
  LEARNER,
  LEARNER2,
  ASSESSOR,
  TRAINER,
  VERIFIER,
  actor,
  C,
} from "../b5/harness";

const DAY = 86400000;
test("POE-AUD-005: provenance of unknown evidence is refused, and another learner's evidence is not shown to a learner", async () => {
  const env = await boot();
  await assert.rejects(
    env.call("POE-AUD-005", { evidenceId: "NOPE" }, VERIFIER),
    (e: any) => e.status === 404,
  );
  await assert.rejects(
    env.call("POE-AUD-005", { evidenceId: "E1" }, LEARNER2),
    (e: any) => e.status === 403,
  );
  env.close();
});
test("POE-AUD-008: decisions are refused for learners, unknown portfolios, portfolios not under review and assessors not assigned", async () => {
  const env = await boot();
  const rec = {
    op: "record",
    portfolioId: "P1",
    criterionId: "C1",
    outcome: "competent",
    rationale: "Measurements were accurate to 1 mm",
  };
  await assert.rejects(
    env.call("POE-AUD-008", rec, LEARNER),
    (e: any) => [403, 422].includes(e.status) && /only assessors/.test(e.message),
  );
  await assert.rejects(
    env.call("POE-AUD-008", { ...rec, portfolioId: "NOPE" }, ASSESSOR),
    (e: any) => e.status === 404,
  );
  await assert.rejects(
    env.call("POE-AUD-008", rec, ASSESSOR),
    (e: any) =>
      [403, 409, 422].includes(e.status) && /under review|not the assigned/.test(e.message),
  ); // P1 is active, not under review
  await assert.rejects(
    env.call(
      "POE-AUD-008",
      {
        op: "correct",
        decisionId: "NOPE",
        outcome: "competent",
        rationale: "long enough rationale",
        reason: "long enough reason",
      },
      ASSESSOR,
    ),
    (e: any) => [404, 422].includes(e.status),
  );
  env.close();
});
test("POE-AUD-011: administrative actions must look like area.verb and sensitive ones need a written reason", async () => {
  const env = await boot({ demo: false });
  await assert.rejects(
    env.call(
      "POE-AUD-011",
      { op: "record", action: "oops", entity: "user", entityId: "U1" },
      ADMIN,
    ),
    (e: any) => e.status === 422 && /area\.verb/.test(e.message),
  );
  const ok: any = await env.call(
    "POE-AUD-011",
    {
      op: "record",
      action: "config.change",
      entity: "setting",
      entityId: "S1",
      reason: "raised the upload limit for video evidence",
    },
    ADMIN,
  );
  assert.ok(ok);
  await assert.rejects(
    env.call(
      "POE-AUD-011",
      { op: "record", action: "service.call", entity: "x", entityId: "y" },
      ADMIN,
    ),
    (e: any) => [403, 422].includes(e.status),
  ); // namespaces used by the system itself are reserved
  env.close();
});
test("POE-REP-008: missing-evidence reports refuse unknown and other learners' portfolios, and programme reports are for staff only", async () => {
  const env = await boot();
  await assert.rejects(
    env.call("POE-REP-008", { scope: "portfolio", portfolioId: "NOPE" }, ADMIN),
    (e: any) => e.status === 404,
  );
  await assert.rejects(
    env.call("POE-REP-008", { scope: "portfolio", portfolioId: "P1" }, LEARNER2),
    (e: any) => e.status === 403,
  );
  await assert.rejects(
    env.call("POE-REP-008", { scope: "programme", programmeId: "PRG1" }, LEARNER),
    (e: any) => e.status === 403 || e.status === 422,
  );
  env.close();
});
test("POE-REP-011: a review that is not yet due, or that is already closed, is not reported as overdue", async () => {
  const env = await boot();
  const mk = (id: string, due: number, status: string) =>
    env.app.store.put(C.review, id, {
      id,
      portfolioId: "P1",
      assessorId: "A1",
      assignedAt: env.clock.now.toISOString(),
      dueAt: new Date(env.clock.now.getTime() + due).toISOString(),
      status,
      escalationLevel: 0,
    });
  mk("R-future", 5 * DAY, "open");
  mk("R-closed", -5 * DAY, "completed");
  mk("R-late", -5 * DAY, "open");
  const r: any = await env.call("POE-REP-011", {}, ADMIN);
  assert.deepEqual(
    r.rows.map((x: any) => x.reviewId),
    ["R-late"],
  );
  env.close();
});
test("POE-REP-017: a programme where learners have too little workplace evidence reports shortfalls, and an impossible threshold is not silently met", async () => {
  const env = await boot();
  const r: any = await env.call(
    "POE-REP-017",
    { programmeId: "PRG1", minItems: 5, minWeeks: 4 },
    ADMIN,
  );
  assert.ok(r.learners >= 1);
  assert.equal(r.compliant, 0);
  assert.ok(r.shortfalls.length >= 1 && r.shortfalls[0].reasons.length >= 1);
  env.close();
});
test("POE-REP-018: required evidence kinds that no learner has are listed as missing", async () => {
  const env = await boot();
  const r: any = await env.call(
    "POE-REP-018",
    { programmeId: "PRG1", requiredKinds: ["video", "image"], minPerKind: 1 },
    ADMIN,
  );
  assert.ok(r.missingByKind.video >= 1);
  assert.ok(!r.missingByKind.image);
  assert.ok(r.shortfalls.some((s: any) => s.missingKinds.includes("video")));
  env.close();
});
test("POE-STO-006: storage consumption is not shown across programmes to a learner", async () => {
  const env = await boot();
  await assert.rejects(env.call("POE-STO-006", { by: "programme" }, LEARNER), (e: any) =>
    [403, 422].includes(e.status),
  );
  env.close();
});
test("POE-STO-012: integrity hashes are not produced for unknown or other learners' portfolios", async () => {
  const env = await boot();
  await assert.rejects(
    env.call("POE-STO-012", { portfolioId: "NOPE" }, ADMIN),
    (e: any) => e.status === 404,
  );
  await assert.rejects(
    env.call("POE-STO-012", { portfolioId: "P1" }, actor("L2", "student")),
    (e: any) => e.status === 403,
  );
  const ok: any = await env.call("POE-STO-012", { portfolioId: "P1" }, ADMIN);
  assert.equal(ok.checked, ok.ok);
  assert.equal(ok.problems.length, 0);
  env.close();
});
test("POE-STO-017: a backup name that tries to leave the backup folder is refused", async () => {
  const env = await boot({ demo: false, dataDir: tmpDir("poe-sto017-") });
  for (const name of ["../../etc/passwd", "..\\x", "/abs/path", "a/b", ""])
    await assert.rejects(
      env.call("POE-STO-017", { op: "verify", name }, ADMIN),
      (e: any) => e.status === 422 || e.status === 404,
      name,
    );
  env.close();
});
void TRAINER;
void ASSESSOR;
