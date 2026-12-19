import test from "node:test";
import assert from "node:assert/strict";
import * as L from "../src/lib/a37-sim-rules.ts";
const now = new Date("2027-01-20T09:00:00Z");
const H = 3_600_000,
  D = 86_400_000;
test("SIM029: return paths stay inside the portal", () => {
  for (const ok of ["/student/labs", "/trainer/virtual-lab", "/lab/return"])
    assert.equal(L.returnPathProblem(ok), null);
  for (const bad of [
    "",
    "https://evil.com",
    "//evil.com",
    "/\\evil",
    "/student/../admin/x",
    "javascript:alert(1)",
    "/admin/users",
    "student/labs",
    "/student/\u0000x",
    "/" + "a".repeat(300),
  ])
    assert.ok(L.returnPathProblem(bad), bad);
  assert.equal(L.safeReturn("//evil.com"), "/student/dashboard");
  assert.equal(L.safeReturn("/student/labs"), "/student/labs");
  assert.equal(L.safeReturn(null, "/x"), "/x");
  assert.notEqual(L.newState(), L.newState());
  assert.ok(L.newState().length >= 30);
  const l: L.Launch = {
    status: "opened",
    issuedAt: new Date(now.getTime() - 2 * H),
    expiresAt: now,
    returnedAt: null,
    lastActivityAt: null,
  };
  assert.equal(L.returnProblem(l, now), null);
  assert.match(L.returnProblem({ ...l, returnedAt: now }, now)!, /already closed/);
  assert.match(
    L.returnProblem({ ...l, issuedAt: new Date(now.getTime() - 30 * H) }, now)!,
    /too old/,
  );
  assert.match(
    L.returnDestination({ returnPath: "/student/labs" }, "completed").banner,
    /submitted/,
  );
  assert.equal(L.returnDestination({ returnPath: "//evil" }, "exited").path, "/student/dashboard");
  assert.match(L.returnDestination({ returnPath: "/student/labs" }, "failed").banner, /problem/);
});
test("SIM002: launch gate", () => {
  const ok: L.LaunchInput = {
    contentType: "lab",
    lessonPublished: true,
    enrolled: true,
    labEnabled: true,
    labConfigured: true,
    deadline: null,
    openLaunches: 0,
  };
  assert.equal(L.launchProblem(ok), null);
  assert.match(L.launchProblem({ ...ok, contentType: "video" })!, /does not open/);
  assert.match(L.launchProblem({ ...ok, lessonPublished: false })!, /not published/);
  assert.match(L.launchProblem({ ...ok, enrolled: false })!, /enrolled/);
  assert.match(L.launchProblem({ ...ok, labEnabled: false })!, /switched off/);
  assert.match(L.launchProblem({ ...ok, labConfigured: false })!, /not been set up/);
  assert.match(L.launchProblem({ ...ok, openLaunches: 3 })!, /three open/);
  assert.match(
    L.launchProblem({
      ...ok,
      deadline: { state: "closed", effectiveDue: now, hoursLeft: -5, extended: false },
    })!,
    /deadline/,
  );
  assert.match(
    L.launchProblem({
      ...ok,
      deadline: { state: "not_open", effectiveDue: now, hoursLeft: 50, extended: false },
    })!,
    /not open yet/,
  );
  assert.equal(
    L.launchProblem({
      ...ok,
      deadline: { state: "late", effectiveDue: now, hoursLeft: -1, extended: false },
    }),
    null,
  );
  assert.equal(L.activityRefProblem("accounting/ledger-1"), null);
  assert.match(L.activityRefProblem(null)!, /no lab activity/);
  assert.match(L.activityRefProblem("../x")!, /not valid/);
  assert.match(L.activityRefProblem("a b")!, /not valid/);
});
test("SIM013: deadlines, extensions, reminders", () => {
  const d = {
    opensAt: new Date(now.getTime() - D),
    dueAt: new Date(now.getTime() + 10 * H),
    lateUntil: new Date(now.getTime() + 3 * D),
  };
  assert.equal(L.deadlineState(d, null, now).state, "due_soon");
  assert.equal(
    L.deadlineState({ ...d, dueAt: new Date(now.getTime() + 5 * D) }, null, now).state,
    "open",
  );
  assert.equal(
    L.deadlineState({ ...d, opensAt: new Date(now.getTime() + H) }, null, now).state,
    "not_open",
  );
  assert.equal(L.deadlineState(d, null, new Date(now.getTime() + 20 * H)).state, "late");
  assert.equal(L.deadlineState(d, null, new Date(now.getTime() + 5 * D)).state, "closed");
  assert.equal(
    L.deadlineState({ ...d, lateUntil: null }, null, new Date(now.getTime() + 20 * H)).state,
    "closed",
  );
  const ext = new Date(now.getTime() + 5 * D),
    e = L.deadlineState(d, ext, new Date(now.getTime() + 20 * H));
  assert.equal(e.state, "open");
  assert.equal(e.extended, true);
  assert.equal(L.deadlineState(d, new Date(now.getTime() - D), now).extended, false);
  assert.equal(
    L.deadlineProblem(
      { title: "Lab 1", opensAt: null, dueAt: new Date(now.getTime() + D), lateUntil: null },
      now,
    ),
    null,
  );
  assert.match(
    L.deadlineProblem(
      { title: "x", opensAt: null, dueAt: new Date(now.getTime() + D), lateUntil: null },
      now,
    )!,
    /title/,
  );
  assert.match(
    L.deadlineProblem(
      { title: "Lab 1", opensAt: null, dueAt: new Date(now.getTime() - D), lateUntil: null },
      now,
    )!,
    /future/,
  );
  assert.match(
    L.deadlineProblem(
      {
        title: "Lab 1",
        opensAt: new Date(now.getTime() + 2 * D),
        dueAt: new Date(now.getTime() + D),
        lateUntil: null,
      },
      now,
    )!,
    /open before/,
  );
  assert.match(
    L.deadlineProblem(
      {
        title: "Lab 1",
        opensAt: null,
        dueAt: new Date(now.getTime() + D),
        lateUntil: new Date(now.getTime() + 30 * D),
      },
      now,
    )!,
    /14 days/,
  );
  const cur = new Date(now.getTime() + D),
    ok = {
      currentDue: cur,
      newDue: new Date(cur.getTime() + 2 * D),
      reason: "Illness certified by clinic",
      existing: 0,
    };
  assert.equal(L.extensionProblem(ok, now), null);
  assert.match(L.extensionProblem({ ...ok, reason: "short" }, now)!, /reason/);
  assert.match(L.extensionProblem({ ...ok, newDue: cur }, now)!, /later/);
  assert.match(
    L.extensionProblem({ ...ok, newDue: new Date(cur.getTime() + 20 * D) }, now)!,
    /14 days/,
  );
  assert.match(L.extensionProblem({ ...ok, existing: 2 }, now)!, /two extensions/);
  const due = new Date(now.getTime() + 70 * H);
  assert.equal(L.reminderDue(due, now, []), 72);
  assert.equal(L.reminderDue(due, now, [72]), null);
  assert.equal(L.reminderDue(new Date(now.getTime() + 20 * H), now, [72]), 24);
  assert.equal(L.reminderDue(new Date(now.getTime() + 1 * H), now, [72, 24]), 2);
  assert.equal(L.reminderDue(new Date(now.getTime() - H), now, []), null);
  assert.equal(L.reminderDue(new Date(now.getTime() + 100 * H), now, []), null);
});
test("SIM016: recovery", () => {
  const l: L.Launch = {
    status: "opened",
    issuedAt: new Date(now.getTime() - 3 * H),
    expiresAt: now,
    returnedAt: null,
    lastActivityAt: new Date(now.getTime() - H),
  };
  assert.equal(L.recoverability(l, now).action, "resume");
  assert.equal(
    L.recoverability(
      {
        ...l,
        lastActivityAt: new Date(now.getTime() - 13 * H),
        issuedAt: new Date(now.getTime() - 14 * H),
      },
      now,
    ).action,
    "restart",
  );
  assert.equal(
    L.recoverability({ ...l, issuedAt: new Date(now.getTime() - 30 * H), lastActivityAt: now }, now)
      .action,
    "restart",
  );
  assert.equal(L.recoverability({ ...l, returnedAt: now }, now).action, "closed");
  assert.equal(L.recoverability({ ...l, status: "returned" }, now).action, "closed");
  assert.equal(
    L.staleLaunch({ ...l, issuedAt: new Date(now.getTime() - 30 * H), lastActivityAt: null }, now),
    true,
  );
  assert.equal(L.staleLaunch(l, now), false);
  assert.equal(
    L.staleLaunch({ ...l, status: "returned", issuedAt: new Date(0), lastActivityAt: null }, now),
    false,
  );
  assert.equal(
    L.resumeLink("https://lab.org/", "a/b", "r 1"),
    "https://lab.org/launch?activity=a%2Fb&resume=r%201",
  );
  assert.equal(L.resumeLink("https://lab.org", "a", null), "https://lab.org/launch?activity=a");
});
test("SIM017: failure reports", () => {
  assert.equal(
    L.failureProblem({ category: "stuck", description: "The simulation froze at step 3" }),
    null,
  );
  assert.match(
    L.failureProblem({ category: "x", description: "The simulation froze at step 3" })!,
    /Category/,
  );
  assert.match(L.failureProblem({ category: "stuck", description: "froze" })!, /15/);
  assert.equal(L.failurePriority("lost_work"), "high");
  assert.equal(L.failurePriority("cannot_open"), "high");
  assert.equal(L.failurePriority("slow"), "normal");
  assert.equal(
    L.failureOverdue(
      { priority: "high", status: "open", createdAt: new Date(now.getTime() - 25 * H) },
      now,
    ),
    true,
  );
  assert.equal(
    L.failureOverdue(
      { priority: "normal", status: "open", createdAt: new Date(now.getTime() - 25 * H) },
      now,
    ),
    false,
  );
  assert.equal(
    L.failureOverdue({ priority: "high", status: "resolved", createdAt: new Date(0) }, now),
    false,
  );
  assert.equal(L.autoCategory("timeout"), "slow");
  assert.equal(L.autoCategory("503 unreachable"), "cannot_open");
  assert.equal(L.autoCategory("save failed"), "lost_work");
  assert.equal(L.autoCategory("weird"), "other");
  assert.equal(L.failureTransition("open", "triaged"), null);
  assert.match(L.failureTransition("open", "open")!, /cannot become/);
  assert.equal(L.failureTransition("resolved", "open"), null);
});
test("SIM020: access audit patterns", () => {
  const log = (
    userId: string,
    role: string,
    action: string,
    studentId: string | null,
    h = 1,
  ): L.Access => ({ userId, role, action, studentId, at: new Date(now.getTime() - h * H) });
  const bulk = Array.from({ length: 26 }, (_, i) => log("t1", "TRAINER", "view_results", `s${i}`));
  assert.equal(L.suspiciousAccess(bulk, now).length, 1);
  assert.match(L.suspiciousAccess(bulk, now)[0].reason, /26 different/);
  assert.equal(
    L.suspiciousAccess(
      Array.from({ length: 24 }, (_, i) => log("t1", "TRAINER", "view_results", `s${i}`)),
      now,
    ).length,
    0,
  );
  assert.match(
    L.suspiciousAccess([log("s1", "STUDENT", "export_evidence", "s1")], now)[0].reason,
    /staff-only/,
  );
  assert.match(
    L.suspiciousAccess(
      Array.from({ length: 10 }, () => log("a", "ICT_ADMIN", "export_evidence", "s")),
      now,
    )[0].reason,
    /ten or more/,
  );
  assert.equal(
    L.suspiciousAccess(
      bulk.map((b) => ({ ...b, at: new Date(now.getTime() - 40 * H) })),
      now,
    ).length,
    0,
  );
  assert.match(L.accessFilterProblem({ days: 0 })!, /1 to 400/);
  assert.equal(L.accessFilterProblem({ days: 30 }), null);
});
test("SIM009: evidence document, hash, csv, permissions", () => {
  const ev: L.Evidence = {
    activities: [
      {
        type: "scenario.completed",
        occurredAt: new Date("2027-01-10T10:00:00Z"),
        summary: "Finished",
      },
      { type: "scenario.started", occurredAt: new Date("2027-01-10T09:00:00Z"), summary: null },
    ],
    results: [
      {
        id: "r1",
        outcome: "COMPETENT",
        status: "APPROVED",
        decidedAt: new Date("2027-01-11T10:00:00Z"),
        competencyCode: "C1",
        feedback: 'Good, "clear"',
        evidenceContentHash: "abc",
      },
    ],
  };
  const doc = L.evidenceDoc(
    { name: "Jane", number: "S1" },
    { code: "BUS101", title: "Intro" },
    ev,
    now,
  );
  assert.equal(doc.activities[0].type, "scenario.started");
  assert.equal(doc.format, "measur-lab-evidence/1");
  assert.equal(L.evidenceHash(doc), L.evidenceHash(JSON.parse(JSON.stringify(doc))));
  assert.notEqual(
    L.evidenceHash(doc),
    L.evidenceHash({ ...doc, student: { name: "Jan", number: "S1" } }),
  );
  const csv = L.evidenceCsv(doc);
  assert.match(csv, /^kind,at,type_or_outcome,detail\n"activity"/);
  assert.match(csv, /C1 Good, ""clear"""/);
  const b = {
    activities: 1,
    results: 1,
    actorRole: "TRAINER",
    ownRecord: false,
    approvedOnly: false,
    pending: 0,
  };
  assert.equal(L.exportProblem(b), null);
  assert.match(L.exportProblem({ ...b, activities: 0, results: 0 })!, /no lab evidence/);
  assert.match(L.exportProblem({ ...b, actorRole: "STUDENT" })!, /own evidence/);
  assert.match(
    L.exportProblem({ ...b, actorRole: "STUDENT", ownRecord: true, pending: 1 })!,
    /waiting for review/,
  );
  assert.equal(L.exportProblem({ ...b, actorRole: "STUDENT", ownRecord: true }), null);
});
test("SIM023: lab registry", () => {
  const ok = {
    code: "ict-lab",
    name: "ICT Lab",
    family: "ict",
    baseUrlEnv: "ICT_LAB_URL",
    ssoSecretEnv: "ICT_LAB_SSO_SECRET",
  };
  assert.equal(L.labProblem(ok), null);
  assert.match(L.labProblem({ ...ok, code: "ICT Lab" })!, /Code/);
  assert.match(L.labProblem({ ...ok, family: "x" })!, /Family/);
  assert.match(L.labProblem({ ...ok, baseUrlEnv: "https://x.org" })!, /environment variables/);
  assert.match(L.labProblem({ ...ok, name: "x" })!, /name/);
  assert.deepEqual(
    L.labReady(ok, { ICT_LAB_URL: "https://ict.example.org", ICT_LAB_SSO_SECRET: "a".repeat(20) }),
    { urlSet: true, secretSet: true },
  );
  assert.deepEqual(L.labReady(ok, { ICT_LAB_URL: "ict", ICT_LAB_SSO_SECRET: "short" }), {
    urlSet: false,
    secretSet: false,
  });
  assert.equal(L.labUrlProblem("https://lab.org", true), null);
  assert.match(L.labUrlProblem("http://lab.org", true)!, /https/);
  assert.equal(L.labUrlProblem("http://lab.org", false), null);
  assert.match(L.labUrlProblem("https://user:pw@lab.org", true)!, /credentials/);
  assert.match(L.labUrlProblem("lab.org", false)!, /http/);
});
test("SIM028: integration alerts", () => {
  const quiet: L.LabSignals = {
    webhookFailures1h: 0,
    outboxPending: 3,
    oldestOutboxMin: 2,
    ssoFailures1h: 0,
    labsDown: [],
    staleLaunches: 0,
    openFailuresOverdue: 0,
    reconcileDrift: 0,
  };
  assert.deepEqual(L.labAlerts(quiet, "w"), []);
  const a = L.labAlerts(
    {
      webhookFailures1h: 30,
      outboxPending: 60,
      oldestOutboxMin: 150,
      ssoFailures1h: 12,
      labsDown: ["ict-lab"],
      staleLaunches: 25,
      openFailuresOverdue: 2,
      reconcileDrift: 1,
    },
    "w",
  );
  assert.deepEqual(
    a.map((x) => x.kind),
    [
      "webhook_failures",
      "outbox_backlog",
      "sso_failures",
      "lab_unreachable",
      "stale_launches",
      "failure_reports_overdue",
      "reconcile_drift",
    ],
  );
  assert.equal(a[0].severity, "critical");
  assert.equal(a[1].severity, "critical");
  assert.equal(a[3].severity, "critical");
  assert.equal(L.labAlerts({ ...quiet, outboxPending: 50 }, "w")[0].severity, "high");
  assert.equal(L.alertWindow(new Date(0)), "0");
  assert.equal(L.alertWindow(new Date(30 * 60_000)), "1");
});
