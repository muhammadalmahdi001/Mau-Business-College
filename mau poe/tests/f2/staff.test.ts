import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/backend/runtime/app";
import { seedDemo } from "../../src/backend/runtime/demo-seed";
import { seedDemoF2 } from "../../src/backend/runtime/demo-seed-f2";
import { handleBff } from "../../src/backend/bff";
import { suspendedIds } from "../../src/backend/bff/admin";

const A1 = { id: "A1", roles: ["internal_assessor"] } as never;
const A2 = { id: "A2", roles: ["internal_assessor"] } as never;
const COORD = { id: "C1", roles: ["programme_coordinator"] } as never;
const ADMIN = { id: "AD1", roles: ["institution_admin"] } as never;
const LEARNER = { id: "L3", roles: ["student"] } as never;
let appP: Promise<any> | null = null;
const boot = () =>
  (appP ??= (async () => {
    const app = createApp({ secret: "test-secret-test-secret-test-secret" } as never);
    await seedDemo(app);
    await seedDemoF2(app);
    return app;
  })());
const call = (app: any, method: string, path: string, a: any, body: any = {}) =>
  handleBff(
    app,
    {
      method,
      path: "/api/poe/v1" + path.split("?")[0],
      query: new URLSearchParams(path.split("?")[1] ?? ""),
      readJson: async () => body,
    },
    a,
  );
const get = (app: any, p: string, a: any) => call(app, "GET", p, a);
const post = (app: any, p: string, b: any, a: any) => call(app, "POST", p, a, b);

test("navigation is chosen by role and only lists screens that exist", async () => {
  const app = await boot();
  const F4_IDS = new Set([
    "dash",
    "decisions",
    "my_learners",
    "consistency",
    "cohort",
    "supervision",
    "appeals",
    "capacity",
    "reports",
    "security",
    "storage",
    "quality",
    "sla",
  ]);
  const ids = async (a: any) =>
    ((await get(app, "/session", a)).body as any).navigation
      .map((n: any) => n.id)
      .filter((id: string) => !F4_IDS.has(id));
  assert.deepEqual(await ids(A1), ["queue", "actions", "profile"]);
  assert.deepEqual(await ids(COORD), ["overview", "learners", "queue", "assessors", "profile"]);
  assert.deepEqual(await ids(ADMIN), ["overview", "users", "audit", "health", "profile"]);
});

test("the assessor sees only their own queue, with overdue and resubmitted portfolios identified", async () => {
  const app = await boot();
  const q: any = (await get(app, "/review/queue", A1)).body;
  assert.equal(q.scope, "mine");
  assert.ok(q.rows.every((r: any) => r.assessor.id === "A1"));
  assert.equal(q.counts.overdue, 1);
  assert.ok(
    q.rows.some(
      (r: any) => r.learner.name === "Faith Chebet" && r.status === "overdue" && r.overdueDays >= 2,
    ),
  );
  assert.ok(
    q.rows.some((r: any) => r.learner.name === "Amina Hassan" && r.status === "resubmitted"),
  );
  const other: any = (await get(app, "/review/queue", A2)).body;
  assert.ok(other.rows.every((r: any) => r.assessor.id === "A2"));
  const all: any = (await get(app, "/review/queue", COORD)).body;
  assert.equal(all.scope, "all");
  assert.ok(all.rows.length > q.rows.length);
});

test("learners and admins cannot open staff screens, and an assessor cannot open another assessor's portfolio", async () => {
  const app = await boot();
  assert.equal((await get(app, "/review/queue", LEARNER)).status, 403);
  assert.equal((await get(app, "/coordinator/overview", A1)).status, 403);
  assert.equal((await get(app, "/admin/users", A1)).status, 403);
  const theirs: any = ((await get(app, "/review/queue", A2)).body as any).rows[0];
  assert.equal((await get(app, `/review/portfolios/${theirs.portfolioId}`, A1)).status, 403);
  assert.equal((await get(app, `/review/portfolios/${theirs.portfolioId}`, COORD)).status, 200);
});

test("accepting evidence needs all four checks, and an unassigned assessor cannot decide", async () => {
  const app = await boot();
  const m: any = (await get(app, "/review/portfolios/P3", A1)).body;
  const e = m.evidence.find((x: any) => x.canAct);
  const bad = await post(
    app,
    `/review/evidence/${e.id}/decide`,
    {
      action: "accept",
      checks: { valid: true, sufficient: true, authentic: true, current: false },
    },
    A1,
  );
  assert.equal(bad.status >= 400, true);
  assert.equal(
    (
      await post(
        app,
        `/review/evidence/${e.id}/decide`,
        {
          action: "accept",
          checks: { valid: true, sufficient: true, authentic: true, current: true },
        },
        A2,
      )
    ).status,
    403,
  );
  const ok = await post(
    app,
    `/review/evidence/${e.id}/decide`,
    { action: "accept", checks: { valid: true, sufficient: true, authentic: true, current: true } },
    A1,
  );
  assert.equal(ok.status, 200);
  const after: any = (await get(app, "/review/portfolios/P3", A1)).body;
  assert.equal(after.evidence.find((x: any) => x.id === e.id).status, "accepted");
  assert.ok(after.summary.accepted > m.summary.accepted);
  assert.equal(
    (
      await post(
        app,
        `/review/evidence/${e.id}/decide`,
        {
          action: "accept",
          checks: { valid: true, sufficient: true, authentic: true, current: true },
        },
        A1,
      )
    ).status,
    409,
  );
});

test("returning evidence records feedback the learner sees as the reason", async () => {
  const app = await boot();
  const e = ((await get(app, "/review/portfolios/P4", A1)).body as any).evidence.find(
    (x: any) => x.canAct,
  );
  assert.ok(
    (await post(app, `/review/evidence/${e.id}/decide`, { action: "return", reason: "short" }, A1))
      .status >= 400,
  );
  const r = await post(
    app,
    `/review/evidence/${e.id}/decide`,
    {
      action: "return",
      reasonCode: "unclear",
      reason: "The measuring tape is out of focus in this photo.",
      nextStep: "Take it again closer to the work.",
    },
    A1,
  );
  assert.equal(r.status, 200);
  const L4 = { id: "L4", roles: ["student"] } as never;
  const d: any = (await get(app, `/evidence/${e.id}`, L4)).body;
  assert.equal(d.status, "returned");
  assert.match(d.returnReason, /out of focus/);
});

test("decisions need a rationale and the assigned assessor; changing one adds a revision and keeps the old", async () => {
  const app = await boot();
  const body = {
    portfolioId: "P6",
    criterionId: "C1",
    outcome: "competent",
    rationale: "Accurate measurements in all photos.",
  };
  assert.ok((await post(app, "/review/decisions", { ...body, rationale: "ok" }, A1)).status >= 400);
  assert.equal((await post(app, "/review/decisions", body, A2)).status, 403);
  assert.equal((await post(app, "/review/decisions", body, A1)).status, 200);
  const m: any = (await get(app, "/review/portfolios/P6", A1)).body;
  const c = m.units[0].criteria.find((k: any) => k.id === "C1");
  assert.equal(c.decision.outcome, "competent");
  assert.equal((await post(app, "/review/decisions", body, A1)).status, 409);
  assert.equal(
    (
      await post(
        app,
        "/review/decisions",
        {
          portfolioId: "P6",
          decisionId: c.decision.id,
          outcome: "not_yet_competent",
          rationale: "New photo shows a gap in marking out.",
          reason: "Second look at photos",
        },
        A1,
      )
    ).status,
    200,
  );
  const m2: any = (await get(app, "/review/portfolios/P6", A1)).body;
  assert.equal(m2.units[0].criteria.find((k: any) => k.id === "C1").decision.revision, 2);
  assert.ok(m2.decisions.length >= 2);
});

test("handover moves the portfolio and the review, and refuses unsuitable assessors", async () => {
  const app = await boot();
  const opts: any = (await get(app, "/review/portfolios/P8/handover", COORD)).body;
  assert.ok(opts.candidates.some((c: any) => c.id === "A2" && c.eligible));
  assert.equal(opts.candidates.find((c: any) => c.id === "A1").reason, "current");
  assert.equal(
    (
      await post(
        app,
        "/review/handover",
        { portfolioIds: ["P8"], toAssessorId: "A2", reason: "short" },
        COORD,
      )
    ).status >= 400,
    true,
  );
  const r: any = (
    await post(
      app,
      "/review/handover",
      { portfolioIds: ["P8"], toAssessorId: "A2", reason: "Balancing the workload this week" },
      COORD,
    )
  ).body;
  assert.deepEqual(r.done, ["P8"]);
  assert.ok(
    ((await get(app, "/review/queue", A2)).body as any).rows.some(
      (x: any) => x.portfolioId === "P8",
    ),
  );
  assert.ok(
    !((await get(app, "/review/queue", A1)).body as any).rows.some(
      (x: any) => x.portfolioId === "P8",
    ),
  );
  const again: any = (
    await post(
      app,
      "/review/handover",
      { portfolioIds: ["P9"], toAssessorId: "T1", reason: "Trying a non-assessor" },
      COORD,
    )
  ).body;
  assert.equal(again.done.length, 0);
  assert.equal(again.skipped.length, 1);
});

test("the coordinator overview is computed from real records", async () => {
  const app = await boot();
  const o: any = (await get(app, "/coordinator/overview", COORD)).body;
  assert.equal(o.programmes[0].name, "Carpentry Level 3");
  assert.equal(o.counts.learners, 14);
  assert.equal(o.units.length, 4);
  assert.ok(o.kpis.waitingForReview.count > 5);
  const kinds = o.attention.map((a: any) => a.kind);
  assert.ok(kinds.includes("overdue") && kinds.includes("inactive") && kinds.includes("behind"));
  assert.ok(o.assessors.every((a: any) => a.open <= a.capacity + 5));
  const l: any = (await get(app, "/coordinator/learners?filter=overdue", COORD)).body;
  assert.equal(l.rows.length, 1);
});

test("administrators change roles, suspend and invite; every change is audited and suspension is enforced", async () => {
  const app = await boot();
  assert.equal(
    (await post(app, "/admin/users/A2", { role: "internal_assessor,internal_verifier" }, ADMIN))
      .status >= 400,
    true,
  );
  assert.equal((await post(app, "/admin/users/AD1", { role: "student" }, ADMIN)).status, 403);
  assert.equal((await post(app, "/admin/users/A2", { role: "trainer" }, ADMIN)).status, 200);
  const inv: any = (
    await post(
      app,
      "/admin/users",
      { name: "Test Person", email: "test.person@example.test", role: "internal_assessor" },
      ADMIN,
    )
  ).body;
  assert.ok(inv.temporaryPassword.length >= 10);
  const u: any = (await get(app, "/admin/users?tab=invites", ADMIN)).body;
  assert.equal(u.counts.invites, 1);
  assert.equal(u.rows[0].status, "invited");
  assert.ok(JSON.stringify(u).indexOf(inv.temporaryPassword) < 0);
  assert.equal(
    (
      await post(
        app,
        "/admin/users",
        { name: "Dup", email: "x@example.test", username: inv.username, role: "trainer" },
        ADMIN,
      )
    ).status,
    409,
  );
  assert.equal((await post(app, `/admin/users/${inv.id}`, { suspended: true }, ADMIN)).status, 200);
  assert.ok(suspendedIds(app.store).includes(inv.id));
  const login: any = await app.rt.call(
    "POE-SEC-022",
    {
      op: "login",
      username: inv.username,
      password: inv.temporaryPassword,
      secret: "test-secret-test-secret-test-secret",
    },
    { id: "system", roles: ["system_admin"] },
  );
  assert.equal(login.ok, false);
  assert.match(login.message, /suspended/);
  await post(app, `/admin/users/${inv.id}`, { suspended: false }, ADMIN);
  const ok: any = await app.rt.call(
    "POE-SEC-022",
    {
      op: "login",
      username: inv.username,
      password: inv.temporaryPassword,
      secret: "test-secret-test-secret-test-secret",
    },
    { id: "system", roles: ["system_admin"] },
  );
  assert.equal(ok.ok, true);
  const au: any = (await get(app, "/admin/audit?q=role.changed", ADMIN)).body;
  assert.ok(au.rows.length >= 1);
});

test("staff errors read as sentences for staff, with a support reference", async () => {
  const app = await boot();
  const r: any = await post(
    app,
    "/review/decisions",
    {
      portfolioId: "P5",
      criterionId: "C1",
      outcome: "competent",
      rationale: "Long enough rationale text.",
    },
    A2,
  );
  assert.equal(r.status, 403);
  assert.match(r.body.error.why, /assigned assessor/i);
  assert.match(r.body.error.reference, /^REF-/);
});

test("staff notices tell an assessor about new reviews", async () => {
  const app = await boot();
  const n: any = (await get(app, "/notifications", A2)).body;
  assert.ok(
    n.items.some((i: any) => i.kind === "review_assigned" && i.route.startsWith("/review/")),
  );
});
