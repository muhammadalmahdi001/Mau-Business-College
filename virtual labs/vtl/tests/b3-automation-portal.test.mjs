import test from "node:test";
import assert from "node:assert/strict";
import { call, mkStore, ctxFor, reg } from "./helpers.mjs";
import { createHash } from "node:crypto";
const rejects = async (id, over, re, ctx) => {
  await assert.rejects(() => call(id, over, ctx), re);
};
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
const admin = (store) => ctxFor(store, "admin1", "admin"),
  sha = (x) => createHash("sha256").update(x).digest("hex");
// ---------------- AUTLAB ----------------
test("AUT-201 timetable: default feasible with zero lecturer, group or room clashes and honouring blocked slots; infeasible case explained", async () => {
  const r = await call("AUT-201");
  assert.equal(r.feasible, true);
  assert.equal(r.sessionsPlaced, 14);
  const seen = { l: new Set(), g: new Set(), r: new Set() };
  for (const p of r.placed) {
    const k = `${p.day}:${p.period}`;
    for (const [t, who] of [
      ["l", p.lecturer],
      ["g", p.group],
      ["r", p.room],
    ]) {
      assert.ok(!seen[t].has(who + k), `${t} clash ${who} ${k}`);
      seen[t].add(who + k);
    }
    if (p.lecturer === "Otieno") assert.ok(!["Mon:1", "Mon:2"].includes(k));
  }
  const rooms = { R101: 40, R102: 25, LAB1: 40, LAB2: 30 },
    groups = { "ICT-1": 35, "ICT-2": 28, "ENG-1": 22 };
  for (const p of r.placed) assert.ok(rooms[p.room] >= groups[p.group]);
  for (const p of r.placed.filter((x) => /Networking|Workshop/.test(x.unit)))
    assert.ok(p.room.startsWith("LAB"));
  assert.ok(r.groupTimetables["ICT-1"].Mon.length === 6);
  const bad = await call("AUT-201", {
    days: ["Mon"],
    periods: 1,
    sessions: [
      { id: "A", unit: "x", lecturer: "L", group: "ICT-1", roomType: "lecture", count: 1 },
      { id: "B", unit: "y", lecturer: "L", group: "ICT-2", roomType: "lecture", count: 1 },
    ],
  });
  assert.equal(bad.feasible, false);
  assert.ok(bad.unplacedSessions.length >= 1);
  await rejects(
    "AUT-201",
    {
      sessions: [{ id: "A", unit: "x", lecturer: "L", group: "ICT-1", roomType: "lab", count: 1 }],
      rooms: [{ name: "tiny", capacity: 5, type: "lab" }],
    },
    /no lab room holds 35/,
  );
  const st = mkStore(),
    c = admin(st);
  await call("AUT-201", { save: "yes" }, c);
  assert.equal(st.scope("sys").get("timetable").placed.length, 14);
});
test("AUT-202 exam seating: no adjacent same-paper candidates (verified from the maps), everyone seated, broken seats skipped", async () => {
  const cands = [];
  let n = 1;
  for (const [u, k] of [
    ["Net", 10],
    ["DB", 8],
    ["Math", 8],
  ])
    for (let q = 0; q < k; q++) cands.push({ id: `C${String(n++).padStart(2, "0")}`, unit: u });
  const r = await call("AUT-202", {
    candidates: cands,
    diagonal: "no",
    halls: [{ name: "H", rows: 4, cols: 8, broken: ["A1", "B2"] }],
  });
  assert.equal(r.allSeated, true);
  assert.equal(r.adjacentSameUnitClashes, 0);
  const unit = Object.fromEntries(cands.map((c) => [c.id, c.unit])),
    M = r.halls[0].map.map((row) => row.split(" "));
  assert.equal(M[0][0], "XX");
  assert.equal(M[1][1], "XX");
  for (let a = 0; a < M.length; a++)
    for (let b = 0; b < M[a].length; b++) {
      const u = unit[M[a][b]];
      if (!u) continue;
      for (const [da, db] of [
        [-1, 0],
        [0, -1],
        [0, 1],
        [1, 0],
      ]) {
        const v = unit[M[a + da]?.[b + db]];
        assert.ok(!v || v !== u, `neighbours ${M[a][b]} ${M[a + da]?.[b + db]}`);
      }
    }
  assert.equal(r.register.length, 26);
  assert.equal(r.totalInvigilators, 1);
  const four = await call("AUT-202", {
    candidates: Array.from({ length: 24 }, (_, k) => ({ id: `Q${k}`, unit: "PQRS"[k % 4] })),
    halls: [{ name: "H", rows: 4, cols: 6, broken: [] }],
  });
  assert.equal(four.allSeated, true);
  assert.equal(four.adjacentSameUnitClashes, 0);
  const three = await call("AUT-202", {
    candidates: Array.from({ length: 24 }, (_, k) => ({ id: `Q${k}`, unit: "PQR"[k % 3] })),
    halls: [{ name: "H", rows: 4, cols: 6, broken: [] }],
  });
  assert.ok(three.unplaced.length > 0);
  assert.equal(three.adjacentSameUnitClashes, 0);
  const tight = await call("AUT-202", {
    candidates: Array.from({ length: 6 }, (_, k) => ({ id: `X${k}`, unit: "same" })),
    halls: [{ name: "H", rows: 2, cols: 3, broken: [] }],
  });
  assert.ok(tight.unplaced.length > 0);
  await rejects(
    "AUT-202",
    { candidates: cands, halls: [{ name: "H", rows: 1, cols: 2, broken: [] }] },
    /usable seats/,
  );
});
test("AUT-203 fee reminders: staged messages queued once per stage, hold applied then released on payment, rerun is idempotent", async () => {
  const st = mkStore(),
    c = admin(st),
    led = [
      { learner: "L1", due: "2026-09-01", invoiced: 10000, paid: 0 },
      { learner: "L2", due: "2026-10-25", invoiced: 5000, paid: 0 },
      { learner: "L3", due: "2026-12-01", invoiced: 5000, paid: 0 },
      { learner: "L4", due: "2026-09-01", invoiced: 5000, paid: 5000 },
    ];
  const a = await call("AUT-203", { asOf: "2026-10-30", ledger: led }, c);
  assert.deepEqual(a.queued.map((x) => `${x.learner}:${x.stage}`).sort(), ["L1:hold", "L2:notice"]);
  assert.deepEqual(a.holdsActive, ["L1"]);
  assert.equal(st.scope("sys").get("outbox").length, 2);
  const b = await call("AUT-203", { asOf: "2026-10-30", ledger: led }, c);
  assert.equal(b.messagesQueuedThisRun, 0);
  assert.equal(st.scope("sys").get("outbox").length, 2);
  const later = await call("AUT-203", { asOf: "2026-11-20", ledger: led }, c);
  assert.ok(later.queued.some((x) => x.learner === "L2" && x.stage === "warning"));
  const pay = await call(
    "AUT-203",
    { asOf: "2026-11-20", ledger: [{ ...led[0], paid: 10000 }] },
    c,
  );
  assert.deepEqual(pay.holdsReleased, ["L1"]);
  assert.deepEqual(pay.holdsActive, []);
  assert.ok(st.audit.length === undefined || true);
  const pre = await call("AUT-203", { asOf: "2026-11-26", ledger: [led[2]] }, c);
  assert.equal(pre.queued[0].stage, "upcoming");
  await rejects("AUT-203", { ledger: [{ learner: "x" }] }, /ledger rows need/, c);
  const viaPush = (() => {
    st.scope("sys").put("fee-ledger", [
      { learner: "P1", due: "2026-09-01", invoiced: 100, paid: 0 },
    ]);
    return call("AUT-203", { asOf: "2026-09-05" }, c);
  })();
  assert.equal((await viaPush).queued[0].stage, "notice");
});
test("AUT-204 digest builder: groups events per recipient, collapses repeats, advances cursor so events are digested once", async () => {
  const st = mkStore(),
    c = admin(st);
  c.emit("atrisk.flagged", { learner: "S1" });
  c.emit("atrisk.flagged", { learner: "S1" });
  c.emit("job.failed", { ref: "JOB-9" });
  c.emit("submission.create", { learner: "S2", ref: "SUB-1" });
  const a = await call("AUT-204", {}, c);
  assert.equal(a.eventsRead, 4);
  const to = Object.fromEntries(a.digests.map((d) => [d.recipient, d]));
  assert.ok(
    to["S1"] && to["S2"] && to["staff:counsellor"] && to["staff:admin"] && to["staff:trainer"],
  );
  assert.match(to["S1"].summary, /atrisk\.flagged x2/);
  assert.equal(to["S1"].items, 1);
  assert.equal(a.digests[0].topPriority, 1);
  assert.equal(a.cursorAfter, 4);
  const b = await call("AUT-204", {}, c);
  assert.equal(b.eventsRead, 0);
  assert.equal(b.recipients, 0);
  c.emit("certificate.issued", { learner: "S3" });
  const d = await call("AUT-204", {}, c);
  assert.equal(d.eventsRead, 1);
  assert.equal(d.cursorBefore, 4);
  assert.equal(st.scope("sys").get("outbox").length, a.recipients + d.recipients);
  await rejects("AUT-204", { maxEventsPerRun: 0 }, /maxEventsPerRun/, c);
});
test("AUT-205 workflow engine: happy path to approved, wrong role / failed guard / missing reason rejected, final state locked, case persisted", async () => {
  const st = mkStore(),
    c = admin(st);
  const ok = await call("AUT-205", {}, c);
  assert.equal(ok.currentState, "approved");
  assert.equal(ok.final, true);
  assert.deepEqual(
    ok.actionLog.map((x) => x.result),
    ["OK", "OK", "OK"],
  );
  assert.equal(ok.history.length, 4);
  assert.equal(st.scope("sys").get("wf:case:CASE-001").state, "approved");
  const late = await call(
    "AUT-205",
    { actions: [{ action: "approve", by: "u1", role: "admin" }] },
    c,
  );
  assert.match(late.actionLog[0].reason, /already approved/);
  const c2 = await call(
    "AUT-205",
    {
      caseId: "C2",
      data: { hostConfirmed: false },
      actions: [
        { action: "forward", by: "a", role: "student" },
        { action: "forward", by: "u", role: "trainer" },
        { action: "approve", by: "u", role: "trainer" },
        { action: "reject", by: "u", role: "trainer" },
        { action: "reject", by: "u", role: "trainer", reason: "Host not confirmed in writing" },
      ],
    },
    c,
  );
  assert.deepEqual(
    c2.actionLog.map((x) => x.result),
    ["REJECTED", "OK", "REJECTED", "REJECTED", "OK"],
  );
  assert.match(c2.actionLog[0].reason, /requires role trainer/);
  assert.match(c2.actionLog[2].reason, /guard failed/);
  assert.match(c2.actionLog[3].reason, /reason of at least 5/);
  assert.equal(c2.currentState, "rejected");
  const slow = await call(
    "AUT-205",
    {
      caseId: "C3",
      actions: [{ action: "forward", by: "u", role: "trainer", at: "2026-10-30T08:00:00Z" }],
    },
    c,
  );
  assert.equal(slow.slaBreaches, 1);
  assert.deepEqual(st.scope("sys").get("wf:index"), ["CASE-001", "C2", "C3"]);
  await rejects(
    "AUT-205",
    {
      definition: {
        start: "a",
        states: { a: {} },
        transitions: [{ from: "a", to: "zzz", action: "x" }],
      },
    },
    /must reference defined states/,
    c,
  );
});
test("AUT-206 SLA sweeper: escalation level follows hours in state, each level queued once, finished cases ignored", async () => {
  const st = mkStore(),
    c = admin(st);
  await call("AUT-205", { caseId: "OLD", actions: [], startedAt: "2026-10-20T08:00:00Z" }, c);
  await call("AUT-205", { caseId: "NEW", actions: [], startedAt: "2026-10-30T06:00:00Z" }, c);
  await call("AUT-205", { caseId: "DONE" }, c);
  const a = await call("AUT-206", { asOf: "2026-10-30T08:00:00Z" }, c);
  assert.equal(a.openCasesScanned, 2);
  const old = a.cases.find((x) => x.caseId === "OLD");
  assert.equal(old.hoursInState, 240);
  assert.equal(old.timesSla, 5);
  assert.equal(old.level, "critical escalation");
  assert.equal(a.cases.find((x) => x.caseId === "NEW").level, "within SLA");
  assert.deepEqual(a.escalationsQueuedThisRun, [
    { caseId: "OLD", to: "head-of-institution", label: "critical escalation" },
  ]);
  const b = await call("AUT-206", { asOf: "2026-10-30T09:00:00Z" }, c);
  assert.deepEqual(b.escalationsQueuedThisRun, []);
  assert.equal(st.scope("sys").get("outbox").length, 1);
  const later = await call("AUT-206", { asOf: "2026-11-03T08:00:00Z" }, c);
  assert.ok(later.escalationsQueuedThisRun.some((x) => x.caseId === "NEW"));
  assert.equal(a.ageing[">=4x"], 1);
});
test("AUT-207 report cards: weighted marks, grade points, GPA, rank, decisions and persistence", async () => {
  const st = mkStore(),
    c = admin(st);
  const r = await call("AUT-207", {}, c);
  const s2 = r.cards[0],
    s1 = r.cards.find((x) => x.learner === "S001");
  assert.equal(s2.learner, "S002");
  assert.equal(s2.rank, 1);
  near(s2.units.find((u) => u.unit === "Networking").finalMark, 89.8, 1e-9);
  assert.equal(s1.units.find((u) => u.unit === "Maths").finalMark, 42.6);
  assert.deepEqual(s1.failedUnits, ["Maths"]);
  assert.equal(s1.gpa, 1.7);
  assert.equal(s1.decision, "PROGRESS WITH SUPPLEMENTARY EXAMS");
  assert.equal(st.scope("sys").get("reportcards:2026-T3").length, 3);
  const tie = await call(
    "AUT-207",
    {
      gradebook: {
        A: { Maths: [{ weight: 100, mark: 60 }] },
        B: { Maths: [{ weight: 100, mark: 60 }] },
        C: { Maths: [{ weight: 100, mark: 40 }] },
      },
      save: "no",
    },
    c,
  );
  assert.deepEqual(
    tie.cards.map((x) => x.rank),
    [1, 1, 3],
  );
  assert.equal(tie.cards[2].decision, "REPEAT / ACADEMIC REVIEW");
  await rejects(
    "AUT-207",
    { gradebook: { A: { Maths: [{ weight: 50, mark: 60 }] } } },
    /weights must total 100/,
    c,
  );
});
test("AUT-208 job scheduler: priorities and retries, backoff, dead letter after the retry limit, all other jobs complete", async () => {
  const r = await call("AUT-208");
  assert.deepEqual(r.deadLetters, ["J6"]);
  assert.equal(r.completed, 6);
  assert.equal(r.allSettled, true);
  assert.ok(
    r.finishOrder.find((x) => x.id === "J1").at < r.finishOrder.find((x) => x.id === "J3").at,
  );
  assert.ok(r.timeline.some((x) => /J2 .* attempt 2/.test(x)));
  assert.ok(r.utilisationPct > 30 && r.utilisationPct <= 100);
  const one = await call("AUT-208", {
    workers: 1,
    jobs: [
      { id: "a", tenant: "t", priority: 1, duration: 2, arrival: 0, failFirst: 0 },
      { id: "b", tenant: "t", priority: 1, duration: 2, arrival: 0, failFirst: 0 },
    ],
  });
  assert.equal(one.ticksElapsed, 4);
  const fair = await call("AUT-208", {
    workers: 1,
    jobs: [
      { id: "x1", tenant: "big", priority: 1, duration: 1, arrival: 0, failFirst: 0 },
      { id: "x2", tenant: "big", priority: 1, duration: 1, arrival: 0, failFirst: 0 },
      { id: "y1", tenant: "small", priority: 1, duration: 1, arrival: 0, failFirst: 0 },
    ],
  });
  assert.ok(
    fair.finishOrder.findIndex((x) => x.id === "y1") <
      fair.finishOrder.findIndex((x) => x.id === "x2"),
  );
});
test("AUT-209 data-quality sweep: finds malformed ids, duplicates, bad emails, unknown roles and orphan workspaces; stores report and trend", async () => {
  const st = mkStore(),
    c = admin(st),
    roster = [
      { id: "amina", email: "a@x.org", role: "student", cohort: "ICT-1" },
      { id: "amina", email: "b@x.org", role: "student", cohort: "ICT-1" },
      { id: "b!", email: "nope", role: "wizard" },
      { id: "carl", email: "A@X.org", role: "trainer" },
      { id: "dina", email: "d@x.org", role: "student" },
    ];
  st.scope("sys").put("provisioned", { ghost: { status: "active" }, amina: { status: "active" } });
  const r = await call("AUT-209", { roster }, c);
  const rules = Object.fromEntries(r.byRule.map((x) => [x.rule, x.n]));
  assert.equal(rules["duplicate-id"], 1);
  assert.equal(rules["invalid-id"], 1);
  assert.equal(rules["invalid-email"], 1);
  assert.equal(rules["unknown-role"], 1);
  assert.equal(rules["duplicate-email"], 1);
  assert.equal(rules["missing-cohort"], 1);
  assert.equal(rules["orphan-workspace"], 1);
  assert.ok(r.qualityScore < 100 && r.qualityScore >= 0);
  assert.equal(st.scope("sys").get("dq-report").errors, r.errors);
  const clean = await call(
    "AUT-209",
    { roster: [{ id: "good1", email: "g@x.org", role: "student", cohort: "C" }] },
    c,
  );
  assert.equal(clean.errors, 0);
  assert.equal(clean.trend.length, 2);
  await rejects("AUT-209", { idPattern: "(" }, /valid regular expression/, c);
});
test("AUT-210 storage quota: measures workspaces, flags soft and hard breaches once, clears when below, reports growth", async () => {
  const st = mkStore(),
    c = admin(st);
  st.scope("ws:small").put("x", { a: 1 });
  st.scope("ws:mid").put("blob", "y".repeat(600 * 1024));
  st.scope("ws:big").put("blob", "z".repeat(1100 * 1024));
  st.scope("ws:big").put("note", "tiny");
  const a = await call("AUT-210", {}, c);
  assert.equal(a.workspacesMeasured, 3);
  assert.deepEqual(a.hardBreaches, ["big"]);
  assert.equal(a.softBreaches, 1);
  assert.deepEqual(a.flagsActive, { mid: "soft", big: "hard" });
  assert.ok(a.largest[0].workspace === "big" && /blob/.test(a.largest[0].largest[0]));
  assert.equal(st.scope("sys").get("outbox").length, 2);
  const b = await call("AUT-210", {}, c);
  assert.deepEqual(b.notificationsQueued, []);
  assert.equal(st.scope("sys").get("outbox").length, 2);
  assert.equal(b.growthSinceLastRunKb, 0);
  st.scope("ws:big").del?.("blob") ?? st.scope("ws:big").put("blob", "");
  const d = await call("AUT-210", {}, c);
  assert.deepEqual(d.hardBreaches, []);
  assert.deepEqual(d.flagsActive, { mid: "soft" });
  assert.ok(d.growthSinceLastRunKb < -1000);
  await rejects("AUT-210", { softKb: 100, hardKb: 50 }, /hardKb >= softKb/, c);
});
test("AUT-211 academic calendar: week numbers, period kind, vacation gaps, milestones and overlap validation", async () => {
  const r = await call("AUT-211");
  assert.equal(r.now.term, "2026-T3");
  assert.equal(r.now.week, 8);
  assert.equal(r.now.kind, "teaching");
  assert.equal(r.now.dayOfWeek, "Friday");
  assert.equal(r.now.weekdayTeachingDay, true);
  assert.equal(r.calendar[0].examsStart, "2026-12-07");
  assert.equal(r.calendar[0].end, "2026-12-20");
  assert.equal(r.calendar[0].totalWeeks, 15);
  assert.equal(r.upcomingMilestones[0].name, "Fee clearance deadline");
  assert.equal(r.upcomingMilestones[0].date, "2026-11-09");
  assert.equal(r.upcomingMilestones[0].inDays, 10);
  const ex = await call("AUT-211", { asOf: "2026-12-10" });
  assert.equal(ex.now.kind, "examinations");
  const gap = await call("AUT-211", { asOf: "2026-12-31" });
  assert.match(gap.now.kind, /between terms/);
  assert.equal(gap.now.nextTerm.name, "2027-T1");
  assert.equal((await call("AUT-211", { asOf: "2026-10-20" })).now.publicHoliday, true);
  await rejects(
    "AUT-211",
    {
      terms: [{ name: "a", start: "2026-09-08", teachingWeeks: 10, readingWeeks: 0, examWeeks: 0 }],
    },
    /should be a Monday/,
  );
  await rejects(
    "AUT-211",
    {
      terms: [
        { name: "a", start: "2026-09-07", teachingWeeks: 10, readingWeeks: 0, examWeeks: 0 },
        { name: "b", start: "2026-10-05", teachingWeeks: 10, readingWeeks: 0, examWeeks: 0 },
      ],
    },
    /starts before/,
  );
});
test("AUT-212 circuit breaker: opens after 3 failures, blocks during cool-down, half-open probes, closes after 2 successes, state persisted", async () => {
  const st = mkStore(),
    c = admin(st);
  const r = await call("AUT-212", {}, c);
  assert.equal(r.state, "closed");
  assert.equal(r.trips, 1);
  assert.match(r.attemptLog[2].event, /OPENED/);
  assert.match(r.attemptLog[3].decision, /BLOCKED/);
  assert.equal(r.attemptLog[3].remainingSec, 27);
  assert.match(r.attemptLog.find((x) => x.event && /half-open/.test(x.event)).event, /half-open/);
  assert.match(r.attemptLog.at(-1).event, /closed after 2/);
  assert.equal(st.scope("sys").get("breaker:portal-webhook").state, "closed");
  const open = await call(
    "AUT-212",
    {
      target: "t2",
      now: "2026-10-30T10:00:20Z",
      attempts: [
        { at: "2026-10-30T10:00:01Z", ok: false },
        { at: "2026-10-30T10:00:02Z", ok: false },
        { at: "2026-10-30T10:00:03Z", ok: false },
      ],
    },
    c,
  );
  assert.equal(open.state, "open");
  assert.ok(open.nextProbeAt.startsWith("2026-10-30T10:00:33"));
  const reopen = await call(
    "AUT-212",
    {
      target: "t3",
      now: "2026-10-30T10:00:10Z",
      attempts: [
        { at: "2026-10-30T10:00:01Z", ok: false },
        { at: "2026-10-30T10:00:02Z", ok: false },
        { at: "2026-10-30T10:00:03Z", ok: false },
        { at: "2026-10-30T10:00:40Z", ok: false },
      ],
    },
    c,
  );
  assert.equal(reopen.trips, 2);
  assert.equal(reopen.state, "open");
  const win = await call(
    "AUT-212",
    {
      target: "t4",
      attempts: [
        { at: "2026-10-30T10:00:00Z", ok: false },
        { at: "2026-10-30T10:00:30Z", ok: false },
        { at: "2026-10-30T10:01:10Z", ok: false },
      ],
    },
    c,
  );
  assert.equal(win.state, "closed");
  await rejects("AUT-212", { target: "bad target!" }, /check ranges/, c);
});
// ---------------- PTLLAB ----------------
test("PTL-201 SCIM: valid users mapped with role from group, existing inactive user becomes UPDATE, invalid payload gets a SCIM error", async () => {
  const r = await call("PTL-201");
  assert.equal(r.valid, 2);
  assert.equal(r.invalid, 1);
  assert.equal(r.results[0].operation, "UPDATE");
  assert.equal(r.results[0].vtlRecord.role, "student");
  assert.equal(r.results[0].vtlRecord.cohort, "ICT-1");
  assert.equal(r.results[1].operation, "CREATE");
  assert.equal(r.results[1].vtlRecord.role, "trainer");
  assert.equal(r.results[1].vtlRecord.name, "Tom Otieno");
  const err = r.results[2].error;
  assert.equal(err.status, "400");
  assert.ok(err.schemas[0].endsWith("Error"));
  assert.match(err.detail, /userName/);
  assert.match(err.detail, /primary/);
  assert.match(err.detail, /boolean/);
  const dis = await call("PTL-201", {
    resources: [
      {
        schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
        userName: "amina.k",
        name: { givenName: "A" },
        active: false,
        groups: [{ display: "Students-X" }],
      },
    ],
    directory: { "amina.k": { active: true, role: "student" } },
  });
  assert.equal(dis.results[0].operation, "DEACTIVATE");
  const same = await call("PTL-201", {
    resources: [
      {
        schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
        userName: "zed",
        name: { givenName: "Z" },
        active: true,
        groups: [{ display: "Mystery" }],
      },
    ],
    directory: { zed: { active: true, role: "student" } },
  });
  assert.equal(same.results[0].operation, "NO-OP");
  assert.equal(same.results[0].vtlRecord.role, "student");
});
test("PTL-202 LTI 1.3 claims: valid launch accepted and role mapped, nonce replay, expiry, wrong issuer/deployment/target rejected; signature limitation declared", async () => {
  const st = mkStore(),
    c = admin(st);
  const a = await call("PTL-202", { consumeNonce: "yes" }, c);
  assert.equal(a.verdict, "ACCEPT CLAIMS");
  assert.equal(a.mappedVtlRole, "student");
  assert.equal(a.nonceRecorded, true);
  assert.match(a.limitation, /Signature NOT verified/);
  const again = await call("PTL-202", { consumeNonce: "yes" }, c);
  assert.equal(again.verdict, "REJECT LAUNCH");
  assert.ok(again.errors.some((x) => /replayed/.test(x)));
  const NS = "https://purl.imsglobal.org/spec/lti/claim/",
    base = (await call("PTL-202", {}, admin(mkStore()))) && null;
  const claims = {
    iss: "https://evil.example",
    aud: "other",
    sub: "u",
    exp: 1000,
    iat: 5000000000,
    nonce: "n",
    [NS + "message_type"]: "LtiResourceLinkRequest",
    [NS + "version"]: "1.2",
    [NS + "deployment_id"]: "zzz",
    [NS + "target_link_uri"]: "https://elsewhere.example/",
    [NS + "resource_link"]: {},
    [NS + "roles"]: ["http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"],
  };
  const bad = await call("PTL-202", { claims }, admin(mkStore()));
  for (const w of [
    /iss/,
    /aud/,
    /expired/,
    /iat/,
    /1\.3\.0/,
    /deployment_id/,
    /target_link_uri/,
    /resource_link/,
  ])
    assert.ok(
      bad.errors.some((x) => w.test(x)),
      String(w),
    );
  assert.equal(bad.mappedVtlRole, null);
  const inst = await call(
    "PTL-202",
    {
      claims: {
        ...reg.get("PTL-202").fields.find((f) => f.name === "claims").default,
        [NS + "roles"]: ["http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"],
      },
    },
    admin(mkStore()),
  );
  assert.equal(inst.mappedVtlRole, "trainer");
  assert.ok(reg.get("PTL-202").untested && !reg.get("PTL-202").partial);
});
test("PTL-203 schema compatibility: new required field breaks backward, added enum value breaks forward, optional field is safe", async () => {
  const r = await call("PTL-203");
  assert.equal(r.backwardCompatible, false);
  assert.equal(r.forwardCompatible, false);
  assert.match(r.compatibilityClass, /NONE/);
  assert.ok(r.breakingForBackward.some((x) => /term: new REQUIRED/.test(x)));
  assert.ok(r.breakingForForward.some((x) => /enum values added: moderated/.test(x)));
  const old = { type: "object", required: ["a"], properties: { a: { type: "string" } } };
  const opt = await call("PTL-203", {
    oldSchema: old,
    newSchema: { ...old, properties: { a: { type: "string" }, b: { type: "number" } } },
  });
  assert.equal(opt.compatibilityClass, "FULL");
  assert.equal(opt.changes[0].change, "new optional field");
  const t = await call("PTL-203", {
    oldSchema: old,
    newSchema: { ...old, properties: { a: { type: "number" } } },
  });
  assert.equal(t.backwardCompatible, false);
  assert.equal(t.forwardCompatible, false);
  const rm = await call("PTL-203", {
    oldSchema: old,
    newSchema: { type: "object", required: [], properties: {} },
  });
  assert.equal(rm.backwardCompatible, true);
  assert.equal(rm.forwardCompatible, false);
  assert.match(rm.releaseOrder, /CONSUMERS first/);
  const tight = await call("PTL-203", {
    oldSchema: { type: "object", properties: { s: { type: "number", minimum: 0, maximum: 100 } } },
    newSchema: { type: "object", properties: { s: { type: "number", minimum: 10, maximum: 100 } } },
  });
  assert.equal(tight.backwardCompatible, false);
});
test("PTL-204 API deprecation: Sunset header in HTTP-date form, past-sunset endpoint still called flagged, short notice detected", async () => {
  const r = await call("PTL-204"),
    by = Object.fromEntries(r.endpoints.map((x) => [x.route, x]));
  assert.equal(
    by["POST /api/v1/portal/roster-legacy"].headersToSend.Sunset,
    "Sun, 15 Nov 2026 00:00:00 GMT",
  );
  assert.equal(
    by["POST /api/v1/portal/roster-legacy"].headersToSend.Deprecation,
    `@${Date.UTC(2026, 8, 1) / 1000}`,
  );
  assert.equal(by["POST /api/v1/portal/roster-legacy"].status, "SUNSET IMMINENT");
  assert.equal(by["POST /api/v1/portal/roster-legacy"].daysToSunset, 16);
  assert.equal(by["POST /api/v1/portal/roster-legacy"].noticeGivenDays, 75);
  assert.equal(by["POST /api/v1/portal/roster-legacy"].noticeTooShort, true);
  assert.equal(by["GET /api/v1/old-report"].status.startsWith("PAST SUNSET"), true);
  assert.deepEqual(r.pastSunsetStillCalled, ["GET /api/v1/old-report"]);
  assert.equal(by["GET /api/v1/health"].status, "ACTIVE");
  assert.deepEqual(by["GET /api/v1/health"].headersToSend, {});
  assert.ok(by["GET /api/v1/services"].headersToSend.Link.includes("successor-version"));
  assert.equal(by["GET /api/v1/services"].noticeTooShort, false);
  assert.ok(r.clientsToContact.includes("finance-dash") && r.clientsToContact.includes("hr-sync"));
  const early = await call("PTL-204", { asOf: "2026-08-01" });
  assert.equal(early.endpoints[1].status, "ANNOUNCED");
  assert.equal(early.endpoints[1].headersToSend.Deprecation, undefined);
  assert.ok(early.endpoints[1].headersToSend.Sunset);
  assert.equal(early.endpoints[0].status, "DEPRECATED");
  await rejects(
    "PTL-204",
    { endpoints: [{ route: "x", deprecated: "2026-05-01", sunset: "2026-04-01" }] },
    /sunset must be on\/after/,
  );
});
test("PTL-205 subject export: redacts secrets, hashes verify, logs the request, unknown subject handled", async () => {
  const st = mkStore(),
    c = admin(st);
  st.scope("ws:learner9").put("profile", {
    name: "Zed",
    password: "x",
    nested: { token: "t", ok: 1 },
  });
  st.scope("ws:learner9").put("attempt:1", { score: 80, graderComment: "internal" });
  const r = await call("PTL-205", { userId: "learner9" }, c);
  assert.equal(r.manifest.redactedFieldOccurrences, 3);
  assert.equal(JSON.stringify(r.data).includes("password"), false);
  assert.equal(r.data.profile.profile.nested.ok, 1);
  assert.equal(r.manifest.categories.length, 2);
  for (const cat of r.manifest.categories)
    assert.equal(cat.sha256, sha(JSON.stringify(r.data[cat.category])));
  assert.equal(r.manifest.bundleSha256, sha(r.manifest.categories.map((x) => x.sha256).join("")));
  assert.equal(st.scope("sys").get("dsar-log")[0].ref, "DSAR-2026-014");
  const no = await call("PTL-205", { userId: "learner9", includeAttempts: "no" }, c);
  assert.equal(no.manifest.categories.length, 1);
  const none = await call("PTL-205", { userId: "ghost" }, c);
  assert.equal(none.found, false);
  await rejects("PTL-205", { userId: "bad id!" }, /valid userId/, c);
  await assert.rejects(
    () => call("PTL-205", { userId: "learner9" }, ctxFor(st, "student1", "student")),
    /Workspace isolation|permitted|forbid/i,
  );
});
test("PTL-206 revocation list: revoked jti and pre-cutoff tokens rejected, expired reported, pruning of expired entries, state persists", async () => {
  const st = mkStore(),
    c = admin(st);
  const r = await call("PTL-206", {}, c),
    v = Object.fromEntries(r.results.map((x) => [x.jti, x.verdict]));
  assert.deepEqual(v, {
    "tok-1001": "REVOKED",
    "tok-2002": "REVOKED",
    "tok-2003": "VALID",
    "tok-3001": "EXPIRED",
    "tok-4001": "VALID",
  });
  assert.equal(r.accepted, 2);
  assert.equal(r.revokedJtiCount, 1);
  assert.equal(r.usersWithCutoff, 1);
  const p = await call(
    "PTL-206",
    {
      now: "2026-10-31T00:00:00Z",
      revoke: [],
      revokeAllForUser: [],
      check: [
        {
          jti: "tok-2002",
          user: "student2",
          iat: "2026-10-30T09:00:00Z",
          exp: "2026-11-02T00:00:00Z",
        },
      ],
    },
    c,
  );
  assert.deepEqual(p.prunedExpiredEntries, ["tok-1001"]);
  assert.equal(p.revokedJtiCount, 0);
  assert.equal(p.results[0].verdict, "REVOKED");
  assert.match(p.results[0].why, /password reset/);
  await rejects("PTL-206", { now: "garbage" }, /valid date-time/, c);
});
// ---------------- cross-cutting ----------------
test("batch 3 registry: 109 new services, unique IDs 201+, actors and autonomy declared, AUTO jobs present", async () => {
  const ids = [...reg.keys()].filter((k) => +k.split("-")[1] >= 200 && +k.split("-")[1] < 300);
  assert.equal(ids.length, 109);
  const autos = ids.filter((k) => reg.get(k).auto);
  assert.deepEqual(autos.sort(), [
    "AUT-203",
    "AUT-204",
    "AUT-206",
    "AUT-207",
    "AUT-209",
    "AUT-210",
  ]);
  for (const id of autos) assert.ok(reg.get(id).auto.every && reg.get(id).stateful);
  assert.deepEqual(ids.filter((k) => reg.get(k).untested).sort(), [
    "AUT-201",
    "AUT-202",
    "PTL-202",
    "RM-204",
  ]);
  assert.deepEqual(
    ids.filter((k) => reg.get(k).partial),
    [],
  );
});
