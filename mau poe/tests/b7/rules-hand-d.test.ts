import test from "node:test";
import assert from "node:assert/strict";
import { boot, ADMIN, LEARNER, LEARNER2, ASSESSOR, TRAINER, type Env } from "../b5/harness";
import type { Actor } from "../../src/backend/core/types";

/** The call must be refused with a message matching `re` for at least one of the actors (some portfolios restrict who may act; the rule under test is the message). */
async function refusedWith(
  env: Env,
  code: string,
  input: unknown,
  re: RegExp,
  actors: Actor[] = [ASSESSOR, TRAINER, ADMIN],
) {
  const seen: string[] = [];
  for (const a of actors) {
    try {
      await env.call(code, input, a);
      seen.push(`${a.id}: accepted`);
    } catch (e: any) {
      if (re.test(e.message)) return;
      seen.push(`${a.id}: ${e.message}`);
    }
  }
  assert.fail(`${code}: expected a refusal matching ${re}; got ${seen.join(" | ")}`);
}
const notMine = ["POE-CONT-002", "POE-CONT-007", "POE-CONT-008", "POE-CONT-018"] as const;

test("POE-CONT-002/007/008/018: progress views refuse another learner's portfolio and an unknown portfolio", async () => {
  const env = await boot();
  for (const code of notMine) {
    const input =
      code === "POE-CONT-002"
        ? { portfolioId: "P1", startDate: "2026-09-01" }
        : { portfolioId: "P1" };
    await assert.rejects(
      env.call(code, input, LEARNER2),
      (e: any) => e.status === 403,
      `${code} leaked a portfolio to another learner`,
    );
    await assert.rejects(
      env.call(code, { ...input, portfolioId: "NOPE" }, ADMIN),
      (e: any) => e.status === 404,
      `${code} accepted an unknown portfolio`,
    );
  }
  env.close();
});
test("POE-CONT-004: feedback must be concrete (8+ words, a next step), must not state a result, cannot be self-given, and only the author withdraws it", async () => {
  const env = await boot();
  const give = (o: object) => ({
    op: "give",
    portfolioId: "P1",
    evidenceId: "E1",
    text: "Good photo, show the tape end more clearly next time please",
    nextStep: "Retake with the zero mark visible",
    ...o,
  });
  await refusedWith(env, "POE-CONT-004", give({ text: "Good photo" }), /at least 8 words/);
  await refusedWith(env, "POE-CONT-004", give({ nextStep: "" }), /concrete next step/);
  await refusedWith(
    env,
    "POE-CONT-004",
    give({ text: "This work is competent and meets every criterion for the unit" }),
    /must not state a result/,
  );
  await assert.rejects(env.call("POE-CONT-004", give({}), LEARNER), (e: any) =>
    [403, 422].includes(e.status),
  ); // a learner cannot give feedback on their own portfolio
  await assert.rejects(
    env.call("POE-CONT-004", { op: "withdraw", id: "NOPE", reason: "mistake made" }, ASSESSOR),
    (e: any) => e.status === 404,
  );
  env.close();
});
test("POE-CONT-013: task completion refuses an unknown task and another learner's portfolio", async () => {
  const env = await boot();
  await assert.rejects(
    env.call("POE-CONT-013", { op: "start", portfolioId: "P1", taskId: "T-NOPE" }, LEARNER),
    (e: any) => e.status === 404,
  );
  await assert.rejects(
    env.call("POE-CONT-013", { op: "start", portfolioId: "P1", taskId: "T-NOPE" }, LEARNER2),
    (e: any) => e.status === 403 || e.status === 404,
  );
  await assert.rejects(
    env.call(
      "POE-CONT-013",
      { op: "waive", portfolioId: "P1", taskId: "T-NOPE", reason: "not applicable here" },
      LEARNER,
    ),
    (e: any) => [403, 404].includes(e.status),
  );
  env.close();
});
test("POE-CONT-015: an incomplete assessment event needs staff, a described reason, a past schedule date and a future follow-up", async () => {
  const env = await boot();
  const rec = (o: object) => ({
    op: "record_incomplete",
    portfolioId: "P1",
    scheduledFor: "2026-10-20",
    reason: "learner_absent",
    detail: "Learner did not attend the practical session",
    followUpBy: "2026-10-30",
    ...o,
  });
  await assert.rejects(env.call("POE-CONT-015", rec({}), LEARNER), (e: any) =>
    [403, 422].includes(e.status),
  );
  await refusedWith(env, "POE-CONT-015", rec({ detail: "absent" }), /at least 10 characters/);
  await refusedWith(
    env,
    "POE-CONT-015",
    rec({ followUpBy: "2026-10-01" }),
    /cannot be in the past/,
  );
  await refusedWith(
    env,
    "POE-CONT-015",
    rec({ scheduledFor: "2027-01-01" }),
    /cannot be incomplete yet/,
  );
  await assert.rejects(
    env.call(
      "POE-CONT-015",
      { op: "close", id: "NOPE", reason: "closed without completion" },
      ADMIN,
    ),
    (e: any) => e.status === 404,
  );
  env.close();
});
test("POE-QUAL-010: reviewing a duplicate flag needs an existing flag and recorded reasoning", async () => {
  const env = await boot();
  await assert.rejects(
    env.call(
      "POE-QUAL-010",
      { op: "review", flagId: "NOPE", decision: "dismissed", note: "different photos" },
      ASSESSOR,
    ),
    (e: any) => e.status === 404,
  );
  await assert.rejects(
    env.call(
      "POE-QUAL-010",
      { op: "review", flagId: "NOPE", decision: "confirmed", note: "" },
      ASSESSOR,
    ),
    (e: any) => [404, 422].includes(e.status),
  );
  env.close();
});
test("POE-FOL-007: folio numbers are not assigned in another learner's portfolio, and an unknown portfolio is refused", async () => {
  const env = await boot();
  await assert.rejects(
    env.call("POE-FOL-007", { op: "assign", portfolioId: "P1" }, LEARNER2),
    (e: any) => e.status === 403,
  );
  await assert.rejects(
    env.call("POE-FOL-007", { op: "assign", portfolioId: "NOPE" }, ADMIN),
    (e: any) => e.status === 404,
  );
  await assert.rejects(
    env.call(
      "POE-FOL-007",
      { op: "assign", portfolioId: "P1", evidenceIds: ["E-NOT-HERE"] },
      LEARNER,
    ),
    (e: any) => e.status === 422 || e.status === 404,
  );
  env.close();
});
test("POE-FOL-022: a snapshot is refused while evidence has no folio number, and another learner cannot take or read one", async () => {
  const env = await boot();
  await refusedWith(
    env,
    "POE-FOL-022",
    { op: "take", portfolioId: "P1", reason: "submission" },
    /have no folio number yet/,
    [LEARNER, ADMIN, ASSESSOR],
  );
  await assert.rejects(
    env.call("POE-FOL-022", { op: "take", portfolioId: "P1", reason: "submission" }, LEARNER2),
    (e: any) => e.status === 403,
  );
  await assert.rejects(
    env.call("POE-FOL-022", { op: "verify", snapshotId: "NOPE" }, ADMIN),
    (e: any) => e.status === 404,
  );
  env.close();
});
test("POE-FOL-023: physical index entries need a label, a custodian, a binder for page numbers, a valid page range and non-overlapping pages", async () => {
  const env = await boot();
  const add = (o: object) => ({
    op: "add",
    portfolioId: "P1",
    label: "Binder A",
    description: "Written test paper",
    kind: "document",
    custodian: "T1",
    binderNo: "B1",
    pageFrom: 1,
    pageTo: 5,
    ...o,
  });
  const t = (o: object, re: RegExp) =>
    refusedWith(env, "POE-FOL-023", add(o), re, [LEARNER, TRAINER, ADMIN]);
  await t({ label: "" }, /give a label and a description/);
  await t({ custodian: "" }, /say who holds it/);
  await t({ binderNo: undefined }, /need a binder number/);
  await t({ pageFrom: 9, pageTo: 2 }, /invalid page range/);
  let ok = false;
  for (const a of [LEARNER, TRAINER, ADMIN]) {
    try {
      await env.call("POE-FOL-023", add({}), a);
      ok = true;
      await refusedWith(
        env,
        "POE-FOL-023",
        add({ label: "Binder A2", pageFrom: 3, pageTo: 8 }),
        /pages overlap/,
        [a],
      );
      break;
    } catch {
      /* try next actor */
    }
  }
  assert.ok(ok, "a valid entry should be accepted by at least one authorised actor");
  env.close();
});
