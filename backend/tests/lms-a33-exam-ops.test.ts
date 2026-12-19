import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a33-exam-rules.ts";
const now = new Date("2026-10-28T08:00:00Z");
const at = (h: number) => new Date(now.getTime() + h * 3_600_000);

test("EXM002: scheduling needs venue, length, lead time and seats; venue and candidate clashes found", () => {
  const ok = {
    startsAt: at(48),
    durationMinutes: 120,
    venue: "Hall A",
    capacity: 100,
    candidates: 80,
  };
  assert.equal(R.scheduleProblem(ok, now), null);
  assert.match(R.scheduleProblem({ ...ok, venue: " " }, now)!, /venue/);
  assert.match(R.scheduleProblem({ ...ok, durationMinutes: null }, now)!, /length/);
  assert.match(R.scheduleProblem({ ...ok, startsAt: at(1) }, now)!, /2 hours/);
  assert.match(R.scheduleProblem({ ...ok, candidates: 120 }, now)!, /seats 100/);
  const s = { startsAt: at(48), endsAt: R.slotEnd(at(48), 120), venue: "Hall A" };
  assert.ok(R.venueClash(s, [{ startsAt: at(49), endsAt: at(51), venue: "hall a" }]));
  assert.equal(R.venueClash(s, [{ startsAt: at(49), endsAt: at(51), venue: "Hall B" }]), null);
  assert.deepEqual(
    R.candidateClashes(s, [
      { assessmentId: "x", startsAt: at(47), endsAt: at(49) },
      { assessmentId: "y", startsAt: at(60), endsAt: at(62) },
    ]),
    ["x"],
  );
  assert.match(
    R.rescheduleProblem({ reason: "short", sameAsBefore: false, alreadyStarted: false })!,
    /reason/,
  );
  assert.match(
    R.rescheduleProblem({
      reason: "Power cut at venue",
      sameAsBefore: false,
      alreadyStarted: true,
    })!,
    /started/,
  );
});
test("EXM004: eligibility collects every reason and honours policy", () => {
  const p = R.normaliseEligibility({ requireFeeClearance: true, maxOutstanding: 500 });
  const base = {
    enrolmentAllowed: true,
    attendanceBlock: null,
    identityBlock: null,
    outstanding: 0,
    attemptsLeft: true,
  };
  assert.deepEqual(R.eligibilityDecision(base, p), { eligible: true, reasons: [] });
  const d = R.eligibilityDecision(
    {
      ...base,
      enrolmentAllowed: false,
      attendanceBlock: "Attendance too low",
      outstanding: 900,
      attemptsLeft: false,
    },
    p,
  );
  assert.equal(d.eligible, false);
  assert.equal(d.reasons.length, 4);
  assert.equal(
    R.eligibilityDecision({ ...base, outstanding: 900 }, R.DEFAULT_ELIGIBILITY).eligible,
    true,
  );
  assert.equal(R.eligibilityDecision({ ...base, outstanding: 400 }, p).eligible, true);
  assert.deepEqual(R.normaliseEligibility({ maxOutstanding: -5, requireEnrolment: false }), {
    requireFeeClearance: false,
    maxOutstanding: 0,
    requireEnrolment: false,
  });
});
test("EXM005: registration diff adds, restores and withdraws", () => {
  assert.deepEqual(
    R.registrationDiff(
      ["a", "b", "c"],
      [
        { studentId: "a", status: "registered" },
        { studentId: "b", status: "withdrawn" },
        { studentId: "z", status: "registered" },
      ],
    ),
    { toAdd: ["c"], toRestore: ["b"], toWithdraw: ["z"] },
  );
});
test("EXM006: timetable groups by day and exports valid ics", () => {
  const e = (id: string, h: number) => ({
    assessmentId: id,
    title: "Paper; 1",
    courseTitle: "Plumbing, L3",
    startsAt: at(h),
    endsAt: at(h + 2),
    venue: "Hall A",
    section: null,
  });
  const g = R.groupByDay([e("b", 30), e("a", 5), e("c", 6)]);
  assert.equal(g[0].entries.map((x) => x.assessmentId).join(""), "ac");
  assert.equal(g.length, 2);
  const ics = R.timetableIcs([e("a", 5)], now);
  assert.match(ics, /^BEGIN:VCALENDAR/);
  assert.match(ics, /SUMMARY:Paper\\; 1 \(Plumbing\\, L3\)/);
  assert.match(ics, /DTSTART:20261028T130000Z/);
  assert.match(ics, /END:VCALENDAR$/);
});
test("EXM013: sets are balanced, reproducible, validated and applied in order", () => {
  const pool = ["q1", "q2", "q3", "q4", "q5", "q6"],
    cands = ["u1", "u2", "u3", "u4"];
  const a = R.assignSets(pool, cands, 3, "s"),
    b = R.assignSets(pool, cands, 3, "s");
  assert.deepEqual([...a], [...b]);
  const use = new Map<string, number>();
  for (const ids of a.values()) {
    assert.equal(ids.length, 3);
    for (const q of ids) use.set(q, (use.get(q) ?? 0) + 1);
  }
  assert.ok(Math.max(...use.values()) - Math.min(...use.values()) <= 1);
  assert.match(R.candidateSetProblem([], pool)!, /at least one/);
  assert.match(R.candidateSetProblem(["q1", "q1"], pool)!, /twice/);
  assert.match(R.candidateSetProblem(["q1", "zz"], pool)!, /not part/);
  assert.deepEqual(
    R.applySet([{ id: "q1" }, { id: "q2" }, { id: "q3" }], ["q3", "q1"]).map((q) => q.id),
    ["q3", "q1"],
  );
  assert.equal(R.applySet([{ id: "q1" }], null).length, 1);
});
test("EXM016: a session expires after duration + accommodation + grace", () => {
  const started = now;
  assert.equal(
    R.sessionExpired({
      startedAt: started,
      durationMinutes: 60,
      extraMinutes: 0,
      now: new Date(now.getTime() + 60 * 60_000),
    }),
    false,
  );
  assert.equal(
    R.sessionExpired({
      startedAt: started,
      durationMinutes: 60,
      extraMinutes: 0,
      now: new Date(now.getTime() + 61 * 60_000),
    }),
    true,
  );
  assert.equal(
    R.sessionExpired({
      startedAt: started,
      durationMinutes: 60,
      extraMinutes: 15,
      now: new Date(now.getTime() + 70 * 60_000),
    }),
    false,
  );
  assert.equal(
    R.sessionExpired({ startedAt: started, durationMinutes: null, extraMinutes: 0, now: at(100) }),
    false,
  );
});
test("EXM026: allocation is even, second markers differ, existing allocations are skipped", () => {
  const subs = Array.from({ length: 10 }, (_, i) => `s${i}`);
  const { allocations } = R.allocateMarkers(subs, ["m1", "m2", "m3"], { secondMarkPercent: 30 });
  const first = allocations.filter((a) => a.role === "first"),
    second = allocations.filter((a) => a.role === "second");
  assert.equal(first.length, 10);
  assert.equal(second.length, 3);
  for (const s of second)
    assert.notEqual(first.find((f) => f.submissionId === s.submissionId)!.markerId, s.markerId);
  const loads = ["m1", "m2", "m3"].map((m) => allocations.filter((a) => a.markerId === m).length);
  assert.ok(Math.max(...loads) - Math.min(...loads) <= 1);
  assert.equal(
    R.allocateMarkers(subs, ["m1"], { secondMarkPercent: 100 }).allocations.filter(
      (a) => a.role === "second",
    ).length,
    0,
  );
  assert.equal(
    R.allocateMarkers(subs, ["m1"], { secondMarkPercent: 0, alreadyAllocated: new Set(subs) })
      .allocations.length,
    0,
  );
  assert.match(
    R.allocationProblem({ markers: ["a", "a"], secondMarkPercent: 10, unmarkedScripts: 3 })!,
    /twice/,
  );
  assert.match(
    R.allocationProblem({ markers: ["a"], secondMarkPercent: 10, unmarkedScripts: 0 })!,
    /no scripts/,
  );
});
test("GRD042: errors are classified, retried with backoff and abandoned", () => {
  assert.equal(R.classifySyncError("Invalid parameter value detected"), "permanent");
  assert.equal(R.classifySyncError("Moodle request timed out"), "transient");
  const a = R.nextRetryAt(1, now)!,
    b = R.nextRetryAt(3, now)!;
  assert.ok(b.getTime() > a.getTime());
  assert.equal(R.nextRetryAt(R.MAX_GRADE_SYNC_ATTEMPTS, now), null);
  assert.ok(R.nextRetryAt(5, now)!.getTime() - now.getTime() <= 6 * 3_600_000);
  assert.match(R.gradePayloadProblem({ percent: 120, studentId: "s", itemId: "i" })!, /0 and 100/);
  assert.equal(R.gradePayloadProblem({ percent: 55, studentId: "s", itemId: "i" }), null);
});
