import { test } from "node:test";
import {
  ADMIN,
  ASSESSOR,
  C,
  DAY,
  HOUR,
  LEARNER,
  SYSTEM,
  VERIFIER,
  assert,
  boot,
  putPortfolio,
  refused,
} from "./harness";

test("POE-AUTO-001: a matching rule produces its actions with event data bound in; disabled rules and unresolved bindings are skipped with a reason", async () => {
  const env = await boot({ demo: false });
  const rules = [
    {
      id: "r1",
      on: "evidence.accepted",
      enabled: true,
      when: { path: "event.data.kind", op: "eq", value: "image" },
      actions: [{ service: "POE-OPS-002", input: { evidenceId: { $: "event.data.evidenceId" } } }],
    },
    {
      id: "r2",
      on: "evidence.*",
      enabled: false,
      actions: [{ service: "POE-OPS-002", input: {} }],
    },
    {
      id: "r3",
      on: "evidence.accepted",
      enabled: true,
      actions: [{ service: "POE-OPS-002", input: { evidenceId: { $: "event.data.nope" } } }],
    },
  ];
  const out = await env.call<any>("POE-AUTO-001", {
    rules,
    event: { type: "evidence.accepted", data: { kind: "image", evidenceId: "E9" } },
  });
  assert.deepEqual(
    out.matches.map((m: any) => m.ruleId),
    ["r1"],
  );
  assert.deepEqual(out.matches[0].actions[0].input, { evidenceId: "E9" });
  assert.ok(out.skipped.some((s: any) => s.ruleId === "r2" && /disabled/.test(s.reason)));
  assert.ok(out.skipped.some((s: any) => s.ruleId === "r3"));
  const none = await env.call<any>("POE-AUTO-001", {
    rules,
    event: { type: "evidence.accepted", data: { kind: "pdf", evidenceId: "E9" } },
  });
  assert.ok(!none.matches.some((m: any) => m.ruleId === "r1"));
  env.close();
});

test("POE-AUTO-001: conditions reject a regex that could backtrack catastrophically", async () => {
  const env = await boot({ demo: false });
  const rules = [
    {
      id: "bad",
      on: "x.y",
      enabled: true,
      when: { path: "event.data.s", op: "matches", value: "(a+)+$" },
      actions: [{ service: "POE-OPS-002", input: {} }],
    },
  ];
  const out = await env.call<any>("POE-AUTO-001", {
    rules,
    event: { type: "x.y", data: { s: "aaaa" } },
  });
  assert.equal(out.matches.length, 0);
  assert.ok(out.skipped.some((s: any) => s.ruleId === "bad"));
  env.close();
});

test("POE-AUTO-002: a schedule preview lists real fire times in Nairobi time and reports what a downtime would do", async () => {
  const env = await boot({ demo: false });
  const out = await env.call<any>("POE-AUTO-002", {
    cron: "0 8 * * 1-5",
    fromIso: "2026-10-22T00:00:00Z",
    count: 3,
  });
  assert.deepEqual(out.nextRuns, [
    "2026-10-22T05:00:00.000Z",
    "2026-10-23T05:00:00.000Z",
    "2026-10-26T05:00:00.000Z",
  ]);
  assert.equal(out.firesPerDay, 1);
  const dt = await env.call<any>("POE-AUTO-002", {
    cron: "0 * * * *",
    fromIso: "2026-10-22T00:00:00Z",
    downtime: { fromIso: "2026-10-22T01:30:00Z", toIso: "2026-10-22T04:30:00Z" },
    misfire: "fire_once",
  });
  assert.equal(dt.downtimeEffect.missedSlots, 3);
  assert.equal(dt.downtimeEffect.wouldRun, "one catch-up");
  const bad = await env.call<any>("POE-AUTO-002", {
    cron: "61 * * * *",
    fromIso: "2026-10-22T00:00:00Z",
  });
  assert.equal(bad.valid, false);
  assert.ok(bad.error);
  env.close();
});

test("POE-AUTO-003: submission assigns the least-loaded independent assessor, never the trainer, and is idempotent", async () => {
  const env = await boot();
  env.app.store.put(C.staff, "A2", {
    id: "A2",
    name: "Second",
    roles: ["internal_assessor"],
    active: true,
    capacity: 5,
    programmes: ["PRG1"],
  });
  env.app.store.put(C.staff, "T1", {
    id: "T1",
    name: "Tom",
    roles: ["trainer", "internal_assessor"],
    active: true,
    capacity: 30,
    programmes: ["PRG1"],
  });
  putPortfolio(env, "P2", { state: "submitted" });
  putPortfolio(env, "P3", { state: "submitted", learnerId: "L2" });
  const first = await env.call<any>("POE-AUTO-003", { portfolioId: "P2" });
  assert.equal(first.assigned, true);
  assert.notEqual(first.assessorId, "T1");
  assert.ok(first.rejected.some((r: any) => r.id === "T1" && /trainer/.test(r.reason)));
  const again = await env.call<any>("POE-AUTO-003", { portfolioId: "P2" });
  assert.equal(again.reviewId, first.reviewId);
  const second = await env.call<any>("POE-AUTO-003", { portfolioId: "P3" });
  assert.notEqual(second.assessorId, first.assessorId, "load should spread");
  assert.equal(env.app.store.get<any>(C.portfolio, "P2")!.assessorId, first.assessorId);
  assert.ok(
    env.app.store
      .list(C.outbox)
      .some((n: any) => n.doc.template === "review.assigned" && n.doc.to === first.assessorId),
  );
  env.close();
});

test("POE-AUTO-003: no eligible assessor alerts coordinators instead of assigning someone unsuitable; draft portfolios are refused", async () => {
  const env = await boot();
  putPortfolio(env, "P2", { state: "submitted", programmeId: "OTHER" });
  const r = await env.call<any>("POE-AUTO-003", { portfolioId: "P2" });
  assert.equal(r.assigned, false);
  assert.ok(r.rejected.length >= 1);
  assert.ok(env.app.rt.bus.since(0, 100).some((e) => e.type === "review.unassignable"));
  putPortfolio(env, "P3", { state: "draft" });
  assert.equal((await refused(env.call("POE-AUTO-003", { portfolioId: "P3" }))).status, 409);
  env.close();
});

test("POE-AUTO-004: overdue reviews climb the ladder once per level and never re-notify", async () => {
  const env = await boot();
  putPortfolio(env, "P2", { state: "under_review", assessorId: "A1" });
  env.app.store.put(C.staff, "C1", {
    id: "C1",
    name: "Coord",
    roles: ["programme_coordinator"],
    active: true,
    capacity: 1,
  });
  env.app.store.put(C.review, "R-1", {
    id: "R-1",
    portfolioId: "P2",
    assessorId: "A1",
    assignedAt: env.clock.now.toISOString(),
    dueAt: new Date(env.clock.now.getTime() + 5 * DAY).toISOString(),
    status: "open",
    escalationLevel: 0,
  });
  assert.equal((await env.call<any>("POE-AUTO-004", { slaBusinessHours: 16 })).escalated.length, 0);
  env.tick(2 * DAY + 3 * HOUR);
  const a = await env.call<any>("POE-AUTO-004", { slaBusinessHours: 16 });
  assert.equal(a.escalated.length, 1);
  assert.ok(a.escalated[0].to >= 1);
  const again = await env.call<any>("POE-AUTO-004", { slaBusinessHours: 16 });
  assert.equal(again.escalated.length, 0, "same level must not be raised twice");
  env.tick(14 * DAY);
  const b = await env.call<any>("POE-AUTO-004", { slaBusinessHours: 16 });
  assert.equal(b.escalated[0].to, 4);
  assert.deepEqual(b.reassignProposed, ["R-1"]);
  const mails = env.app.store.list(C.outbox).map((n: any) => n.doc.template);
  assert.ok(mails.includes("review.reminder") && mails.includes("review.overdue_coordinator"));
  assert.equal(
    new Set(env.app.store.list(C.outbox).map((n: any) => n.doc.dedupeKey)).size,
    env.app.store.list(C.outbox).length,
  );
  env.close();
});

test("POE-AUTO-005: reminders go out on the configured day offsets once, wait out quiet hours, and stop when the portfolio is submitted", async () => {
  const env = await boot();
  putPortfolio(env, "P2", {
    dueAt: new Date(env.clock.now.getTime() + 3 * DAY + HOUR).toISOString(),
  });
  const a = await env.call<any>("POE-AUTO-005", {});
  assert.equal(a.plans.filter((p: any) => p.portfolioId === "P2").length, 1);
  assert.ok(a.queued >= 1);
  const b = await env.call<any>("POE-AUTO-005", {});
  assert.equal(b.queued, 0);
  assert.ok(b.duplicates >= 1);
  env.app.store.put(C.portfolio, "P2", {
    ...env.app.store.get<any>(C.portfolio, "P2"),
    state: "submitted",
  });
  assert.equal((await env.call<any>("POE-AUTO-005", {})).plans.length, 0);
  env.clock.now = new Date("2026-10-22T20:30:00Z");
  putPortfolio(env, "P4", { dueAt: new Date(env.clock.now.getTime() + 3 * DAY).toISOString() });
  const night = await env.call<any>("POE-AUTO-005", {});
  const plan = night.plans.find((p: any) => p.portfolioId === "P4");
  assert.ok(
    Date.parse(plan.sendAfter) > env.clock.now.getTime(),
    "a 23:30 local reminder waits until morning",
  );
  assert.equal((await refused(env.call("POE-AUTO-005", { offsets: [-1] }))).status, 422);
  env.close();
});

test("POE-AUTO-006: verification sampling is reproducible, covers every assessor, never assigns a verifier to their own decision", async () => {
  const env = await boot();
  env.app.store.put(C.staff, "A2", {
    id: "A2",
    name: "Two",
    roles: ["internal_assessor", "internal_verifier"],
    active: true,
    capacity: 5,
  });
  const mk = (id: string, by: string, status = "final") =>
    env.app.store.put(C.decision, id, {
      id,
      portfolioId: "P1",
      outcome: "competent",
      decidedBy: by,
      decidedAt: `2026-10-0${1 + (Number(id.slice(1)) % 8)}T10:00:00Z`,
      revision: 1,
      status,
      hash: "h",
      prevHash: "p",
    });
  for (let k = 0; k < 10; k++) mk(`D${k}`, k < 5 ? "A1" : "A2");
  mk("D99", "A1", "corrected");
  const x = await env.call<any>("POE-AUTO-006", { ratePct: 30, periodKey: "2026-W43" });
  assert.ok(
    x.plan.selected.some((s: any) => s.decisionId === "D99" && s.reason === "mandatory:corrected"),
  );
  assert.ok(Object.keys(x.plan.perAssessor).length === 2);
  for (const a of x.assigned) {
    const d = env.app.store.get<any>(C.decision, a.decisionId)!;
    assert.notEqual(a.verifierId, d.decidedBy);
  }
  const env2 = await boot();
  env2.app.store.put(C.staff, "A2", {
    id: "A2",
    name: "Two",
    roles: ["internal_assessor", "internal_verifier"],
    active: true,
    capacity: 5,
  });
  for (let k = 0; k < 10; k++)
    env2.app.store.put(C.decision, `D${k}`, env.app.store.get(C.decision, `D${k}`));
  env2.app.store.put(C.decision, "D99", env.app.store.get(C.decision, "D99"));
  const y = await env2.call<any>("POE-AUTO-006", { ratePct: 30, periodKey: "2026-W43" });
  assert.deepEqual(
    y.plan.selected.map((s: any) => s.decisionId).sort(),
    x.plan.selected.map((s: any) => s.decisionId).sort(),
  );
  const second = await env.call<any>("POE-AUTO-006", { ratePct: 30, periodKey: "2026-W43" });
  const already = new Set(x.plan.selected.map((s: any) => s.decisionId));
  assert.ok(
    second.plan.selected.every((s: any) => !already.has(s.decisionId)),
    "a decision is sampled at most once",
  );
  env.close();
  env2.close();
});

test("POE-AUTO-007: first evidence activates a draft, dormant portfolios are flagged once, and returned portfolios notice a response", async () => {
  const env = await boot();
  putPortfolio(env, "PD", { state: "draft" });
  env.app.store.put(C.evidence, "ED", {
    id: "ED",
    portfolioId: "PD",
    learnerId: "L1",
    title: "x",
    kind: "image",
    mime: "image/png",
    sizeBytes: 1,
    sha256: "a".repeat(64),
    collectedAt: env.clock.now.toISOString(),
    submittedAt: env.clock.now.toISOString(),
    status: "submitted",
  });
  const a = await env.call<any>("POE-AUTO-007", { portfolioId: "PD" });
  assert.deepEqual(a.transitioned, ["PD"]);
  assert.equal(env.app.store.get<any>(C.portfolio, "PD")!.state, "active");
  putPortfolio(env, "PS", {
    state: "active",
    lastActivityAt: new Date(env.clock.now.getTime() - 200 * DAY).toISOString(),
  });
  const b = await env.call<any>("POE-AUTO-007", { portfolioId: "PS" });
  assert.equal(b.actions[0].action, "dormant");
  await env.call("POE-AUTO-007", { portfolioId: "PS" });
  assert.equal(
    env.app.rt.bus.since(0, 200).filter((e) => e.type === "portfolio.dormant").length,
    1,
    "dormancy is announced once",
  );
  env.close();
});

test("POE-AUTO-008: closed portfolios past retention are PROPOSED for disposal; holds and appeals block; nothing is deleted", async () => {
  const env = await boot();
  const old = "2015-01-01T00:00:00Z";
  putPortfolio(env, "PA", {
    state: "archived",
    stateHistory: [{ at: old, from: "verified", to: "archived", by: "x" }],
  });
  putPortfolio(env, "PB", {
    state: "archived",
    learnerId: "L2",
    stateHistory: [{ at: old, from: "verified", to: "archived", by: "x" }],
  });
  putPortfolio(env, "PC", {
    state: "archived",
    stateHistory: [{ at: env.clock.now.toISOString(), from: "verified", to: "archived", by: "x" }],
  });
  env.app.store.put(C.legalHold, "H1", {
    id: "H1",
    scope: "portfolio",
    targetId: "PB",
    placedBy: "U1",
    reason: "investigation",
  });
  const r = await env.call<any>("POE-AUTO-008", { retentionYears: 7 });
  assert.deepEqual(
    r.proposed.map((p: any) => p.portfolioId),
    ["PA"],
  );
  assert.ok(r.blocked.some((b: any) => b.portfolioId === "PB"));
  assert.equal(r.retained, 1);
  assert.ok(env.app.store.get(C.portfolio, "PA"), "portfolio must still exist");
  assert.equal(
    (await env.call<any>("POE-AUTO-008", { retentionYears: 7 })).proposed.length,
    0,
    "second run proposes nothing new",
  );
  assert.equal((await refused(env.call("POE-AUTO-008", { retentionYears: 0 }))).status, 422);
  env.close();
});
void ADMIN;
void ASSESSOR;
void LEARNER;
void SYSTEM;
void VERIFIER;
