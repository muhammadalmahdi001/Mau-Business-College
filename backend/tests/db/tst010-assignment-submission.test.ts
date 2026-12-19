// A45 TST010 — real-Postgres: a recorded run drives the pack status (not_run, then passing, then failing) and failures leave a finding.
import assert from "node:assert/strict";
import { dbTest, useDb, resetDb } from "../helpers/db.js";
import * as pack from "../../src/lib/tests-assignment-submission-service.js";
const prisma = await useDb();
const qa = { id: "tst-qa", role: "QA_OFFICER" } as never;
const learner = { id: "tst-learner", role: "STUDENT" } as never;
dbTest("status follows the recorded runs and learners cannot see or record them", async () => {
  await resetDb(prisma);
  await assert.rejects(() => pack.status(learner), /administrators/);
  await assert.rejects(
    () =>
      pack.record(learner, {
        source: "ci",
        tests: 1,
        passed: 1,
        failed: 0,
        skipped: 0,
        durationMs: 5,
      }),
    /administrators|QA/,
  );
  await assert.rejects(
    () =>
      pack.record(qa, { source: "ci", tests: 3, passed: 1, failed: 1, skipped: 0, durationMs: 5 }),
    /add up/,
  );
  const before = await pack.status(qa);
  assert.ok(["not_run", "untested_here"].includes(before.state));
  await pack.record(qa, {
    source: "ci",
    tests: 4,
    passed: 4,
    failed: 0,
    skipped: 0,
    durationMs: 120,
  });
  assert.equal((await pack.status(qa)).state, "passing");
  await pack.record(qa, {
    source: "ci",
    tests: 4,
    passed: 3,
    failed: 1,
    skipped: 0,
    durationMs: 120,
    failures: [{ name: "x", message: "boom" }],
  });
  assert.equal((await pack.status(qa)).state, "failing");
  assert.equal((await pack.findings(qa)).length, 1);
  const sc = await pack.selfCheck(qa);
  assert.equal(sc.failed, 0);
});
