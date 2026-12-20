import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/backend/runtime/app";
import { seedDemo } from "../../src/backend/runtime/demo-seed";
import { seedDemoF2 } from "../../src/backend/runtime/demo-seed-f2";
import { seedDemoF3 } from "../../src/backend/runtime/demo-seed-f3";
import { handleBff } from "../../src/backend/bff";

const V2 = { id: "V2", roles: ["internal_verifier"] } as never;
const A1 = { id: "A1", roles: ["internal_assessor"] } as never;
const T1 = { id: "T1", roles: ["trainer"] } as never;
const L9 = { id: "L9", roles: ["student"] } as never;
const COORD = { id: "C1", roles: ["programme_coordinator"] } as never;
let appP: Promise<any> | null = null;
const boot = () =>
  (appP ??= (async () => {
    const app = createApp({ secret: "test-secret-test-secret-test-secret" } as never);
    await seedDemo(app);
    await seedDemoF2(app);
    await seedDemoF3(app);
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

test("navigation for verifier and trainer lists only built screens", async () => {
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
  assert.deepEqual(await ids(V2), ["overview", "actions", "profile"]);
  assert.deepEqual(await ids(T1), ["overview", "learners", "actions", "profile"]);
});

test("the verifier sample is reproducible, covers every assessor with decisions, and never includes undecided portfolios", async () => {
  const app = await boot();
  const o: any = (await get(app, "/verify/overview", V2)).body;
  assert.ok(o.plan && o.plan.selected >= 2);
  assert.equal(o.plan.seed, "DEMO-2026-Q4");
  const ids = o.rows.map((r: any) => r.portfolioId);
  assert.ok(!ids.includes("P5"));
  assert.ok(o.assessors.length >= 3);
  const again: any = (
    await post(
      app,
      "/verify/sample",
      {
        seed: "DEMO-2026-Q4",
        standardPct: 50,
        newAssessorPct: 100,
        minPerAssessor: 1,
        newAssessorIds: ["A3"],
      },
      V2,
    )
  ).body;
  assert.equal(again.selected, o.plan.selected);
  assert.equal((await post(app, "/verify/sample", { seed: "x" }, V2)).status >= 400, true);
  assert.equal((await get(app, "/verify/overview", A1)).status, 403);
});

test("a finding needs a description and a category, is kept apart from the assessor decision, and the portfolio opens only if sampled", async () => {
  const app = await boot();
  assert.equal((await get(app, "/verify/portfolios/P5", V2)).status, 403);
  const o: any = (await get(app, "/verify/overview?tab=all", V2)).body;
  const pid =
    o.rows.find((r: any) => r.portfolioId !== "P6" && r.portfolioId !== "P12")?.portfolioId ??
    o.rows[0].portfolioId;
  assert.ok(
    (
      await post(
        app,
        `/verify/portfolios/${pid}/findings`,
        { category: "other", severity: "minor", description: "short" },
        V2,
      )
    ).status >= 400,
  );
  const before: any = (await get(app, `/verify/portfolios/${pid}`, V2)).body;
  const decBefore = before.decisions.length;
  const f = await post(
    app,
    `/verify/portfolios/${pid}/findings`,
    {
      category: "record_missing",
      severity: "critical",
      description: "A result is recorded without any evidence reference at all.",
    },
    V2,
  );
  assert.equal(f.status, 201);
  const after: any = (await get(app, `/verify/portfolios/${pid}`, V2)).body;
  assert.equal(after.decisions.length, decBefore);
  assert.equal(after.verification.criticalOpen, 1);
  assert.equal(
    (await post(app, `/verify/portfolios/${pid}/decide`, { outcome: "approve" }, V2)).status >= 400,
    true,
  );
  assert.equal(
    (
      await post(
        app,
        `/verify/portfolios/${pid}/decide`,
        { outcome: "return", reason: "Critical finding open: a result has no evidence behind it." },
        V2,
      )
    ).status,
    200,
  );
  assert.equal(
    ((await get(app, `/verify/portfolios/${pid}`, V2)).body as any).verification.state,
    "returned",
  );
  const n: any = (
    await get(app, "/notifications", {
      id: after.portfolio.assessor.id,
      roles: ["internal_assessor"],
    } as never)
  ).body;
  assert.ok(n.items.some((i: any) => i.kind === "verification_returned"));
});

test("corrective actions respect severity limits and valid owners, are done by the owner and closed by the verifier", async () => {
  const app = await boot();
  const a: any = (await get(app, "/actions?tab=all", V2)).body;
  assert.equal(a.view, "verifier");
  assert.ok(a.counts.all >= 2 && a.counts.overdue >= 1);
  const o: any = (await get(app, "/verify/overview?tab=all", V2)).body;
  const pid =
    o.rows.find((r: any) => r.openFindings > 0 && r.portfolioId !== "P6")?.portfolioId ??
    o.rows.find((r: any) => r.openFindings > 0).portfolioId;
  const m: any = (await get(app, `/verify/portfolios/${pid}`, V2)).body;
  const fid = m.verification.findings[0].id;
  const far = new Date(Date.now() + 120 * 86400000).toISOString().slice(0, 10);
  assert.ok(
    (
      await post(
        app,
        "/verify/actions",
        {
          findingId: fid,
          description: "Ask the learner to add another photo for criterion 2.",
          assigneeId: "T1",
          dueOn: far,
        },
        V2,
      )
    ).status >= 400,
  );
  assert.ok(
    (
      await post(
        app,
        "/verify/actions",
        {
          findingId: fid,
          description: "Ask the learner to add another photo for criterion 2.",
          assigneeId: "V2",
          dueOn: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
        },
        V2,
      )
    ).status >= 400,
  );
  const mine: any = (await get(app, "/actions", T1)).body;
  assert.equal(mine.view, "owner");
  const row = mine.rows[0];
  assert.ok(row);
  assert.equal(
    (await post(app, `/actions/${row.id}`, { status: "done", note: "ok" }, T1)).status >= 400,
    true,
  );
  assert.equal(
    (
      await post(
        app,
        `/actions/${row.id}`,
        { status: "done", note: "Asked the learner and a second photo is now in the portfolio." },
        A1,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await post(
        app,
        `/actions/${row.id}`,
        { status: "closed", note: "Checked the new photo in the portfolio." },
        V2,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await post(
        app,
        `/actions/${row.id}`,
        { status: "done", note: "Asked the learner and a second photo is now in the portfolio." },
        T1,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await post(
        app,
        `/actions/${row.id}`,
        { status: "closed", note: "Checked the new photo in the portfolio." },
        T1,
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await post(
        app,
        `/actions/${row.id}`,
        { status: "closed", note: "Checked the new photo in the portfolio." },
        V2,
      )
    ).status,
    200,
  );
});

test("the trainer sees only their own group, with real reasons someone needs help, and can send one reminder a day", async () => {
  const app = await boot();
  const o: any = (await get(app, "/trainer/overview", T1)).body;
  assert.ok(o.counts.learners >= 12);
  assert.ok(o.attention.some((x: any) => x.kind === "behind"));
  assert.ok(o.attention.some((x: any) => x.kind === "returned"));
  const l: any = (await get(app, "/trainer/learners?filter=returned", T1)).body;
  assert.equal(l.rows.length, 1);
  assert.equal(l.rows[0].learner.name, "Daniel Kiprop");
  assert.equal((await get(app, "/trainer/overview", A1)).status, 403);
  const d: any = (await get(app, "/trainer/learners/P10", T1)).body;
  assert.ok(d.units.length >= 1);
  assert.ok((await post(app, "/trainer/learners/P10/remind", { message: "hi" }, T1)).status >= 400);
  assert.equal(
    (
      await post(
        app,
        "/trainer/learners/P10/remind",
        { message: "Hello Daniel, please add one more clear photo this week." },
        T1,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await post(
        app,
        "/trainer/learners/P10/remind",
        { message: "Hello Daniel, please add one more clear photo this week." },
        T1,
      )
    ).status,
    409,
  );
  const n: any = (await get(app, "/notifications", { id: "L10", roles: ["student"] } as never))
    .body;
  assert.ok(n.items.some((i: any) => i.kind === "nudge_learner"));
  assert.equal((await get(app, "/trainer/learners/P10", COORD)).status, 403);
});
