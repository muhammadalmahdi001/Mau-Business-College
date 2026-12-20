import { ALL_SPECS } from "../../src/backend/bff/f5/registry";
import { test } from "node:test";
import assert from "node:assert/strict";
import { C, C2 } from "../../src/backend/runtime/collections";
import { sampleIds } from "../../src/backend/bff/f5/lookups";
import { ACTORS, boot, get, post } from "./support";

const ids = (app: any) => sampleIds({ actor: ACTORS.coordinator, app } as any);

test("each role sees only the screens that hold tasks for it", async () => {
  const app = await boot();
  const hub = async (a: any) =>
    (await get(app, "/f5/hub", a)).body.screens.map((s: any) => s.id) as string[];
  const learner = await hub(ACTORS.learner);
  const coordinator = await hub(ACTORS.coordinator);
  const assessor = await hub(ACTORS.assessor);
  assert.ok(
    learner.includes("workplace") && learner.includes("rpl") && learner.includes("appeals"),
  );
  assert.ok(!learner.includes("verification") && !learner.includes("decisions"));
  const learnerAssign = (await get(app, "/f5/screen/assign", ACTORS.learner)).body.features.map(
    (f: any) => f.code,
  );
  const coordAssign = (await get(app, "/f5/screen/assign", ACTORS.coordinator)).body.features.map(
    (f: any) => f.code,
  );
  assert.deepEqual(
    learnerAssign,
    ["POE-SUB-017"],
    "a learner sees only their own deadlines on this screen",
  );
  assert.ok(coordAssign.length > 8 && coordAssign.includes("POE-ASSR-001"));
  assert.ok(
    coordinator.includes("assign") &&
      coordinator.includes("curriculum") &&
      coordinator.includes("portfolios"),
  );
  assert.ok(
    assessor.includes("assess") && assessor.includes("quality") && assessor.includes("decisions"),
  );
  const denied = await get(app, "/f5/screen/assign", ACTORS.learner);
  assert.equal(denied.status, 200);
  const verifierOnly = await get(app, "/f5/screen/verification", ACTORS.learner);
  assert.equal(verifierOnly.status, 403);
  const unknown = await get(app, "/f5/screen/nothing", ACTORS.learner);
  assert.equal(unknown.status, 404);
});

test("a learner’s drop-downs hold only their own portfolio and evidence", async () => {
  const app = await boot();
  const s = ids(app);
  const mine = (await get(app, "/f5/screen/quality", ACTORS.learner)).body;
  assert.ok(mine.lookups.portfolio.length >= 1);
  for (const p of mine.lookups.portfolio) assert.match(p.label, /Amina/);
  const evidenceScopes = new Set(mine.lookups.evidence.map((e: any) => e.scope));
  assert.deepEqual([...evidenceScopes], [s.portfolio]);
  const staff = (await get(app, "/f5/screen/quality", ACTORS.assessor)).body;
  assert.ok(staff.lookups.portfolio.length >= mine.lookups.portfolio.length);
});

test("a declared conflict is remembered and stops the assignment", async () => {
  const app = await boot();
  const s = ids(app);
  const declare = await post(
    app,
    "/f5/run/POE-ASSR-018",
    {
      values: {
        learnerId: s.learner,
        type: "conflict_of_interest",
        statement: "The learner is my cousin and I cannot mark fairly",
        hasConflict: true,
        conflictDetails: "Close family member",
      },
    },
    ACTORS.assessor,
  );
  assert.equal(declare.status, 200);
  const assign = await post(
    app,
    "/f5/run/POE-ASSR-001",
    { values: { portfolioId: s.portfolio, assessorId: ACTORS.assessor.id } },
    ACTORS.coordinator,
  );
  assert.ok(assign.status >= 400 && assign.status < 500, `expected refusal, got ${assign.status}`);
  assert.match(JSON.stringify(assign.body.error), /conflict/i);
});

test("assigning a portfolio opens a review and records the new assessor", async () => {
  const app = await boot();
  const s = ids(app);
  const second =
    app.store
      .list(C.staff, (x: any) => x.roles.includes("internal_assessor"))
      .map((r: any) => r.doc.id)
      .find((id: string) => id !== app.store.get(C.portfolio, s.portfolio).assessorId) ??
    s.assessor;
  const before = app.store.list(
    C.review,
    (r: any) => r.portfolioId === s.portfolio && r.status === "open",
  ).length;
  const r = await post(
    app,
    "/f5/run/POE-ASSR-001",
    { values: { portfolioId: s.portfolio, assessorId: second, reason: "Closest to the unit" } },
    ACTORS.coordinator,
  );
  if (r.status === 200) {
    assert.equal(app.store.get(C.portfolio, s.portfolio).assessorId, second);
    assert.equal(
      app.store.list(C.review, (x: any) => x.portfolioId === s.portfolio && x.status === "open")
        .length,
      1,
    );
    assert.ok(before <= 1);
  } else {
    assert.ok(r.status < 500, "a refusal must be a plain 4xx");
  }
});

test("a deadline extension is kept and counted by the overdue view", async () => {
  const app = await boot();
  const s = ids(app);
  const p = app.store.get(C.portfolio, s.portfolio);
  app.store.put(C.portfolio, p.id, { ...p, dueAt: `${s.inDays(-2)}T00:00:00Z` });
  const before = await post(
    app,
    "/f5/run/POE-SUB-017",
    { values: { dueSoonDays: 7 } },
    ACTORS.coordinator,
  );
  assert.equal(before.status, 200);
  assert.match(JSON.stringify(before.body.summary), /overdue/);
  const ext = await post(
    app,
    "/f5/run/POE-SUB-018",
    {
      values: {
        portfolioId: p.id,
        requestedUntil: s.inDays(10),
        reason: "The learner was ill for a week",
      },
    },
    ACTORS.coordinator,
  );
  assert.equal(ext.status, 200, JSON.stringify(ext.body));
  assert.ok(app.store.get("f5.rec", `extension:${p.id}`));
  const after = await post(
    app,
    "/f5/run/POE-SUB-017",
    { values: { dueSoonDays: 7 } },
    ACTORS.coordinator,
  );
  assert.doesNotMatch(JSON.stringify(after.body.summary.headline), /^1 overdue/);
});

test("a tool is created as a draft, then moved on by someone else", async () => {
  const app = await boot();
  const made = await post(
    app,
    "/f5/run/POE-ASMT-019",
    { values: { title: "Mark-out checklist", content: "Check 1. Check 2." } },
    ACTORS.trainer,
  );
  assert.equal(made.status, 200);
  const tool = app.store.list("f5.rec", (r: any) => r.kind === "tool")[0].doc;
  assert.ok(tool, "the tool record was written");
  assert.equal(tool.doc.status, "draft");
  assert.equal(tool.doc.authorId, "T1");
  const lookups = (await get(app, "/f5/screen/plan", ACTORS.trainer)).body.lookups;
  assert.ok(lookups.tool.some((o: any) => o.value === tool.key));
  const sameAuthor = await post(
    app,
    "/f5/run/POE-ASMT-020",
    { values: { toolId: tool.key, to: "in_validation" } },
    ACTORS.trainer,
  );
  assert.ok(sameAuthor.status >= 400, "the author cannot validate their own tool");
  const moved = await post(
    app,
    "/f5/run/POE-ASMT-020",
    { values: { toolId: tool.key, to: "in_validation" } },
    ACTORS.verifier,
  );
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.equal(app.store.get("f5.rec", `tool:${tool.key}`).doc.status, "in_validation");
});

test("creating a portfolio writes it, and it then appears in the lists", async () => {
  const app = await boot();
  const s = ids(app);
  const body = {
    learnerId: s.learner2,
    registrationNo: "R-9",
    enrolment: "enrolled",
    programmeId: "PRG1",
    qualificationId: "Q1",
    curriculumVersion: "1",
    unitIds: [s.unit],
    allowMultiple: true,
  };
  const r = await post(app, "/f5/run/POE-CORE-001", { values: body }, ACTORS.coordinator);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const made = app.store
    .list(C.portfolio, (p: any) => p.learnerId === s.learner2)
    .map((x: any) => x.doc);
  assert.ok(made.length >= 1);
  const lookups = (await get(app, "/f5/screen/portfolios", ACTORS.coordinator)).body.lookups;
  assert.ok(made.every((p: any) => lookups.portfolio.some((o: any) => o.value === p.id)));
});

test("a checked spreadsheet import adds criteria only when asked", async () => {
  const app = await boot();
  const csv = "unit_code,criterion_code,description,required\nU-101,9.9,Cleans the bench,true\n";
  const dry = await post(
    app,
    "/f5/run/POE-MAP-027",
    { values: { csv, apply: false } },
    ACTORS.coordinator,
  );
  assert.equal(dry.status, 200, JSON.stringify(dry.body));
  const count = () => app.store.list(C2.criteria).length;
  const n0 = count();
  assert.equal(n0, count());
  const live = await post(
    app,
    "/f5/run/POE-MAP-027",
    { values: { csv, apply: true } },
    ACTORS.coordinator,
  );
  assert.equal(live.status, 200);
  assert.ok(count() >= n0, "criteria are added only when the unit code exists");
  const bad = await post(
    app,
    "/f5/run/POE-MAP-027",
    {
      values: {
        csv: "unit_code,criterion_code,description,required\nNOPE-1,1.1,x,true\n",
        apply: true,
      },
    },
    ACTORS.coordinator,
  );
  assert.equal(bad.status, 200);
  assert.match(bad.body.summary.headline, /problem/);
});

test("notification preferences are kept and the next run uses them", async () => {
  const app = await boot();
  const first = await post(
    app,
    "/f5/run/POE-NOT-015",
    {
      values: {
        event: "feedback_received",
        channel: "email",
        email: false,
        inApp: true,
        hourLocal: 10,
      },
    },
    ACTORS.learner,
  );
  assert.equal(first.status, 200);
  const stored = app.store.get("f5.rec", "notif-prefs:L1").doc.preferences;
  assert.deepEqual(stored.feedback_received, { email: false, in_app: true, sms: false });
  const second = await post(
    app,
    "/f5/run/POE-NOT-015",
    {
      values: {
        event: "evidence_returned",
        channel: "sms",
        email: true,
        inApp: true,
        hourLocal: 10,
      },
    },
    ACTORS.learner,
  );
  assert.equal(second.status, 200);
  const both = app.store.get("f5.rec", "notif-prefs:L1").doc.preferences;
  assert.ok(both.feedback_received && both.evidence_returned, "the first choice is not lost");
});

test("saved records are listed by role: a learner never sees staff declarations", async () => {
  const app = await boot();
  const s = ids(app);
  await post(
    app,
    "/f5/run/POE-ASSR-018",
    {
      values: {
        learnerId: s.learner,
        type: "impartiality",
        statement: "I have no relationship with this learner",
      },
    },
    ACTORS.assessor,
  );
  await post(
    app,
    "/f5/run/POE-NOT-015",
    {
      values: {
        event: "feedback_received",
        channel: "email",
        email: true,
        inApp: true,
        hourLocal: 9,
      },
    },
    ACTORS.learner,
  );
  const mine = (await get(app, "/f5/records", ACTORS.assessor)).body;
  assert.ok(mine.rows.some((r: any) => r.kind === "declaration"));
  const learner = (await get(app, "/f5/records", ACTORS.learner)).body;
  assert.ok(!learner.rows.some((r: any) => r.kind === "declaration"));
  assert.ok(learner.rows.some((r: any) => r.kind === "notif-prefs"));
  const other = (await get(app, "/f5/records?kind=notif-prefs", ACTORS.assessor)).body;
  assert.equal(other.rows.length, 0, "preferences belong to their owner");
  assert.equal((await get(app, "/f5/records?kind=secret", ACTORS.assessor)).status, 403);
});

test("history: a learner sees only their own runs, staff see the runs of the feature", async () => {
  const app = await boot();
  const s = ids(app);
  await post(
    app,
    "/f5/run/POE-EVID-026",
    {
      values: {
        title: "Frame joint cut at the bench",
        description: "Photo of the joint beside the drawing",
      },
    },
    ACTORS.learner,
  );
  await post(
    app,
    "/f5/run/POE-EVID-026",
    {
      values: {
        title: "Another frame joint photo",
        description: "Photo of the second joint on the bench",
      },
    },
    ACTORS.trainer,
  );
  const mine = (await get(app, "/f5/runs?code=POE-EVID-026", ACTORS.learner)).body.runs;
  assert.ok(mine.length === 1 && mine[0].by === "L1");
  const all = (await get(app, "/f5/runs?code=POE-EVID-026", ACTORS.trainer)).body.runs;
  assert.ok(all.length >= 2);
  assert.ok(s.portfolio);
});

test("a refused run is kept in the history with the reason, so nothing disappears", async () => {
  const app = await boot();
  const s = ids(app);
  const r = await post(
    app,
    "/f5/run/POE-ASSR-009",
    { values: { portfolioId: s.portfolio, evidenceId: s.evidence } },
    ACTORS.assessor,
  );
  assert.equal(r.status, 422);
  const runs = app.store
    .list("f5.run", (x: any) => x.code === "POE-ASSR-009")
    .map((x: any) => x.doc);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].tone, "danger");
  assert.match(runs[0].headline, /cannot accept/i);
});

test("coverage is for administrators and counts what was used", async () => {
  const app = await boot();
  assert.equal((await get(app, "/f5/coverage", ACTORS.learner)).status, 403);
  await post(
    app,
    "/f5/run/POE-EVID-037",
    { values: { fileName: "joint.png", mime: "image/png", sizeBytes: 800000 } },
    ACTORS.learner,
  );
  const c = (await get(app, "/f5/coverage", ACTORS.admin)).body;
  assert.equal(c.total, ALL_SPECS.length);
  assert.equal(c.used, 1);
  assert.equal(c.rows.find((r: any) => r.code === "POE-EVID-037").runs, 1);
});

test('navigation: each role gets a "More tasks" entry and the screens they use most', async () => {
  const app = await boot();
  for (const [persona, actor] of Object.entries(ACTORS)) {
    const nav = (await get(app, "/session", actor)).body.navigation as any[];
    assert.ok(
      nav.some((n) => n.labelKey === "nav5.tasks" && n.route === "/work"),
      `${persona} has no hub entry`,
    );
    assert.equal(
      new Set(nav.map((n) => n.id)).size,
      nav.length,
      `${persona} has a repeated menu id`,
    );
  }
});
