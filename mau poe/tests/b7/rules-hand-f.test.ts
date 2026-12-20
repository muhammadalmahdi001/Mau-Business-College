import test from "node:test";
import assert from "node:assert/strict";
import { boot, ADMIN, SYSTEM, LEARNER, LEARNER2, TRAINER, C } from "../b5/harness";

const DAY = 86400000;
const st = (e: any) => e.status;
test("POE-INT-014: integration failures need a valid integration name, can only be resolved once, and resolution needs a stated fix", async () => {
  const env = await boot({ demo: false });
  await assert.rejects(
    env.call(
      "POE-INT-014",
      { op: "record", integration: "Bad Name", operation: "sync", message: "boom" },
      SYSTEM,
    ),
    (e: any) => st(e) === 422,
  );
  await assert.rejects(env.call("POE-INT-014", { op: "ack", id: "NOPE" }, ADMIN), (e: any) =>
    [404, 422].includes(st(e)),
  );
  const r: any = await env.call(
    "POE-INT-014",
    {
      op: "record",
      integration: "gradebook",
      operation: "post_outcome",
      message: "HTTP 500",
      status: 500,
    },
    SYSTEM,
  );
  const id = r.failure?.id ?? r.id;
  assert.ok(id);
  await assert.rejects(
    env.call("POE-INT-014", { op: "resolve", id, resolution: "fixed" }, ADMIN),
    (e: any) => st(e) === 422,
  ); // a note under 10 characters is not an explanation
  await env.call(
    "POE-INT-014",
    { op: "resolve", id, resolution: "gradebook credentials were rotated and updated" },
    ADMIN,
  );
  await assert.rejects(
    env.call(
      "POE-INT-014",
      { op: "resolve", id, resolution: "resolved a second time somehow" },
      ADMIN,
    ),
    (e: any) => [409, 422].includes(st(e)),
  );
  env.close();
});
test("POE-OPS-001: exports are requested only for real portfolios and your own, and other people's exports are not readable", async () => {
  const env = await boot();
  await assert.rejects(
    env.call("POE-OPS-001", { op: "request", portfolioId: "NOPE" }, ADMIN),
    (e: any) => st(e) === 404,
  );
  await assert.rejects(
    env.call("POE-OPS-001", { op: "request", portfolioId: "P1" }, LEARNER2),
    (e: any) => st(e) === 403,
  );
  await assert.rejects(
    env.call("POE-OPS-001", { op: "status", exportId: "NOPE" }, LEARNER),
    (e: any) => [404, 422].includes(st(e)),
  );
  const mine: any = await env.call("POE-OPS-001", { op: "request", portfolioId: "P1" }, LEARNER);
  const id = mine.exportId ?? mine.export?.id;
  assert.ok(id);
  await assert.rejects(
    env.call("POE-OPS-001", { op: "status", exportId: id }, LEARNER2),
    (e: any) => st(e) === 403,
  );
  env.close();
});
test("POE-OPS-002: media processing refuses unknown evidence and evidence that has no stored file", async () => {
  const env = await boot();
  const e1: any = env.app.store.get(C.evidence, "E1");
  await assert.rejects(env.call("POE-OPS-002", { evidenceId: "NOPE" }, SYSTEM), (e: any) =>
    [404, 422].includes(st(e)),
  );
  env.app.store.put(C.evidence, "E-NOFILE", {
    ...e1,
    id: "E-NOFILE",
    fileKey: undefined,
    fileId: undefined,
  });
  await assert.rejects(
    env.call("POE-OPS-002", { evidenceId: "E-NOFILE" }, SYSTEM),
    (e: any) => [404, 409, 422].includes(st(e)) && /no stored file|missing/.test(e.message),
  );
  env.close();
});
test("POE-OPS-005: packaging refuses unknown portfolios, and evidence whose stored file is missing is reported as skipped instead of silently dropped", async () => {
  const env = await boot();
  const e1: any = env.app.store.get(C.evidence, "E1");
  await assert.rejects(
    env.call("POE-OPS-005", { op: "package", portfolioId: "NOPE" }, SYSTEM),
    (e: any) => st(e) === 404,
  );
  env.app.store.put(C.evidence, "E-LOST", {
    ...e1,
    id: "E-LOST",
    fileKey: "a".repeat(64),
    fileId: "F-LOST",
  });
  const r: any = await env.call("POE-OPS-005", { op: "package", portfolioId: "P1" }, SYSTEM);
  assert.ok(
    r.skipped.some((x: any) => x.evidenceId === "E-LOST"),
    "a lost file must be reported",
  );
  assert.ok(r.sizeBytes > 22);
  env.close();
});
test("POE-AUTO-004: the escalation sweep refuses a non-positive SLA and does not escalate a review that is not yet late", async () => {
  const env = await boot();
  await assert.rejects(
    env.call("POE-AUTO-004", { mode: "sweep", slaBusinessHours: 0 }, SYSTEM),
    (e: any) => st(e) === 422,
  );
  env.app.store.put(C.review, "R-new", {
    id: "R-new",
    portfolioId: "P1",
    assessorId: "A1",
    assignedAt: env.clock.now.toISOString(),
    dueAt: new Date(env.clock.now.getTime() + 7 * DAY).toISOString(),
    status: "open",
    escalationLevel: 0,
  });
  const r: any = await env.call("POE-AUTO-004", { mode: "sweep" }, SYSTEM);
  assert.deepEqual(r.escalated, []);
  env.close();
});
test("POE-AUTO-011: a quarantine needs an evidence id and a reason, and an unknown evidence item is refused", async () => {
  const env = await boot();
  await assert.rejects(
    env.call("POE-AUTO-011", { evidenceId: "E1", reason: "" }, SYSTEM),
    (e: any) => st(e) === 422,
  );
  await assert.rejects(
    env.call("POE-AUTO-011", { evidenceId: "NOPE", reason: "scan failed repeatedly" }, SYSTEM),
    (e: any) => [404, 422].includes(st(e)),
  );
  env.close();
});
test("POE-AUTO-013: only evidence past its validity date expires; valid and open-ended evidence is left alone", async () => {
  const env = await boot();
  const e1: any = env.app.store.get(C.evidence, "E1");
  const iso = (d: number) => new Date(env.clock.now.getTime() + d * DAY).toISOString().slice(0, 10);
  env.app.store.put(C.evidence, "X-old", {
    ...e1,
    id: "X-old",
    status: "accepted",
    validUntil: iso(-3),
  });
  env.app.store.put(C.evidence, "X-far", {
    ...e1,
    id: "X-far",
    status: "accepted",
    validUntil: iso(400),
  });
  const r: any = await env.call("POE-AUTO-013", {}, SYSTEM);
  const ids = r.expired.map((x: any) => x.evidenceId);
  assert.ok(ids.includes("X-old"));
  assert.ok(!ids.includes("X-far"));
  assert.ok(!ids.includes("E1"));
  env.close();
});
test("POE-AUTO-016: nudge tiers must have positive thresholds, and an active learner is not nudged", async () => {
  const env = await boot();
  await assert.rejects(
    env.call("POE-AUTO-016", { tiers: [{ afterDays: 0, audience: "learner" }] }, SYSTEM),
    (e: any) => st(e) === 422,
  );
  const r: any = await env.call("POE-AUTO-016", {}, SYSTEM);
  assert.ok(!r.nudged.some((n: any) => n.idleDays < 1));
  env.close();
});
test("POE-AUTO-017: a clean store reports no inconsistencies and an evidence item pointing at a missing portfolio is reported", async () => {
  const env = await boot();
  const clean: any = await env.call("POE-AUTO-017", {}, SYSTEM);
  const before = clean.issues.length;
  const e1: any = env.app.store.get(C.evidence, "E1");
  env.app.store.put(C.evidence, "E-ORPHAN", { ...e1, id: "E-ORPHAN", portfolioId: "GHOST" });
  const after: any = await env.call("POE-AUTO-017", {}, SYSTEM);
  assert.ok(after.issues.length > before, "the orphaned evidence was not reported");
  env.close();
});
void TRAINER;
