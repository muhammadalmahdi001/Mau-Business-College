import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/lib/a34-cal-rules.ts";
const now = new Date("2026-11-10T09:00:00Z");
const d = (x: number) => new Date(now.getTime() + x * 86_400_000);
const h = (x: number) => new Date(now.getTime() + x * 3_600_000);

test("CAL016: time zones are validated and formatted with the right offset", () => {
  assert.equal(C.validTimezone("Africa/Nairobi"), true);
  assert.equal(C.validTimezone("Mars/Base"), false);
  assert.equal(C.validTimezone(""), false);
  const f = C.formatLocal(new Date("2026-11-10T09:00:00Z"), "Africa/Nairobi");
  assert.deepEqual(
    [f.date, f.time, f.utcOffset, f.iso],
    ["2026-11-10", "12:00", "+03:00", "2026-11-10T12:00:00+03:00"],
  );
  const ny = C.formatLocal(new Date("2026-07-01T16:30:00Z"), "America/New_York");
  assert.deepEqual([ny.time, ny.utcOffset], ["12:30", "-04:00"]);
  assert.equal(
    C.formatLocal(new Date("2026-12-01T16:30:00Z"), "America/New_York").utcOffset,
    "-05:00",
    "winter offset",
  );
  assert.equal(
    C.formatLocal(new Date("2026-11-10T22:30:00Z"), "Africa/Nairobi").date,
    "2026-11-11",
    "crosses midnight",
  );
  assert.equal(C.formatLocal(new Date("2026-11-10T09:00:00Z"), "Asia/Kolkata").utcOffset, "+05:30");
  assert.equal(C.prefProblem({ timezone: "Africa/Nairobi", weekStartsOn: 1 }), null);
  assert.match(C.prefProblem({ timezone: "x/y" })!, /recognised/);
  assert.match(C.prefProblem({ weekStartsOn: 3 })!, /Sunday/);
});
test("CAL011: event validation", () => {
  const ok = {
    title: "Study group",
    startsAt: h(24),
    endsAt: h(25),
    allDay: false,
    timezone: "Africa/Nairobi",
    recurrence: "weekly",
    interval: 1,
    until: d(60),
    count: null,
    attendees: [] as string[],
    now,
  };
  assert.equal(C.eventProblem(ok), null);
  assert.match(C.eventProblem({ ...ok, title: "x" })!, /Name the event/);
  assert.match(C.eventProblem({ ...ok, timezone: "no" })!, /time zone/);
  assert.match(C.eventProblem({ ...ok, endsAt: h(23) })!, /end after/);
  assert.match(C.eventProblem({ ...ok, endsAt: h(60) })!, /24 hours/);
  assert.equal(C.eventProblem({ ...ok, endsAt: h(60), allDay: true }), null);
  assert.match(C.eventProblem({ ...ok, recurrence: "yearly" })!, /Repeat is/);
  assert.match(C.eventProblem({ ...ok, interval: 0 })!, /1 to 12/);
  assert.match(C.eventProblem({ ...ok, until: null })!, /when a repeating event stops/);
  assert.match(C.eventProblem({ ...ok, until: h(1) })!, /before the event/);
  assert.match(C.eventProblem({ ...ok, until: d(500) })!, /about a year/);
  assert.match(C.eventProblem({ ...ok, until: null, count: 500 })!, /1 to 200/);
  assert.match(
    C.eventProblem({ ...ok, attendees: Array.from({ length: 21 }, (_, i) => "u" + i) })!,
    /20 invitees/,
  );
  assert.match(C.eventProblem({ ...ok, attendees: ["a", "a"] })!, /twice/);
  assert.equal(C.eventProblem({ ...ok, recurrence: "none", until: null }), null);
});
test("CAL011: recurrence expands in the event's own wall-clock time, with counts, until and month ends", () => {
  const tz = "Africa/Nairobi";
  const base = {
    startsAt: new Date("2026-11-02T06:00:00Z"),
    endsAt: new Date("2026-11-02T07:00:00Z"),
    allDay: false,
    timezone: tz,
    interval: 1,
    until: null as Date | null,
    count: null as number | null,
  };
  const wk = C.expandOccurrences(
    { ...base, recurrence: "weekly", count: 4 },
    new Date("2026-11-01T00:00:00Z"),
    new Date("2027-01-01T00:00:00Z"),
  );
  assert.deepEqual(
    wk.map((o) => o.start.toISOString().slice(0, 10)),
    ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"],
  );
  assert.equal(
    C.expandOccurrences(
      { ...base, recurrence: "daily", until: new Date("2026-11-05T23:00:00Z") },
      new Date("2026-11-01T00:00:00Z"),
      new Date("2027-01-01T00:00:00Z"),
    ).length,
    4,
  );
  assert.equal(
    C.expandOccurrences(
      { ...base, recurrence: "weekly", interval: 2, count: 3 },
      new Date("2026-11-01T00:00:00Z"),
      new Date("2027-03-01T00:00:00Z"),
    )
      .map((o) => o.start.toISOString().slice(0, 10))
      .join(),
    "2026-11-02,2026-11-16,2026-11-30",
  );
  const mo = C.expandOccurrences(
    {
      ...base,
      startsAt: new Date("2026-01-31T06:00:00Z"),
      endsAt: new Date("2026-01-31T07:00:00Z"),
      recurrence: "monthly",
      count: 3,
    },
    new Date("2026-01-01T00:00:00Z"),
    new Date("2027-01-01T00:00:00Z"),
  );
  assert.deepEqual(
    mo.map((o) => o.start.toISOString().slice(0, 10)),
    ["2026-01-31", "2026-02-28", "2026-03-31"],
  );
  const win = C.expandOccurrences(
    { ...base, recurrence: "weekly", count: 10 },
    new Date("2026-11-10T00:00:00Z"),
    new Date("2026-11-24T00:00:00Z"),
  );
  assert.deepEqual(
    win.map((o) => o.start.toISOString().slice(0, 10)),
    ["2026-11-16", "2026-11-23"],
  );
  const ny = {
    ...base,
    timezone: "America/New_York",
    startsAt: new Date("2026-10-26T13:00:00Z"),
    endsAt: new Date("2026-10-26T14:00:00Z"),
    recurrence: "weekly",
    count: 3,
  };
  assert.deepEqual(
    C.expandOccurrences(ny, new Date("2026-10-01T00:00:00Z"), new Date("2026-12-01T00:00:00Z")).map(
      (o) => o.start.toISOString(),
    ),
    ["2026-10-26T13:00:00.000Z", "2026-11-02T14:00:00.000Z", "2026-11-09T14:00:00.000Z"],
    "09:00 New York stays 09:00 across the clocks going back",
  );
  const none = C.expandOccurrences(
    { ...base, recurrence: "none" },
    new Date("2026-11-01T00:00:00Z"),
    new Date("2026-11-30T00:00:00Z"),
  );
  assert.equal(none.length, 1);
  assert.equal(
    C.expandOccurrences(
      { ...base, recurrence: "none" },
      new Date("2026-12-01T00:00:00Z"),
      new Date("2026-12-30T00:00:00Z"),
    ).length,
    0,
  );
});
test("CAL012/013: exceptions cancel or move a single occurrence", () => {
  const ev = {
    startsAt: new Date("2026-11-02T06:00:00Z"),
    endsAt: new Date("2026-11-02T07:00:00Z"),
    allDay: false,
    timezone: "Africa/Nairobi",
    recurrence: "weekly",
    interval: 1,
    until: null,
    count: 4,
  };
  const exc = [
    {
      occurrenceStart: new Date("2026-11-09T06:00:00Z"),
      kind: "cancelled",
      newStartsAt: null,
      newEndsAt: null,
    },
    {
      occurrenceStart: new Date("2026-11-16T06:00:00Z"),
      kind: "moved",
      newStartsAt: new Date("2026-11-17T12:00:00Z"),
      newEndsAt: new Date("2026-11-17T13:30:00Z"),
    },
  ];
  const o = C.expandOccurrences(
    ev,
    new Date("2026-11-01T00:00:00Z"),
    new Date("2027-01-01T00:00:00Z"),
    exc,
  );
  assert.deepEqual(
    o.map((x) => x.start.toISOString()),
    ["2026-11-02T06:00:00.000Z", "2026-11-17T12:00:00.000Z", "2026-11-23T06:00:00.000Z"],
  );
  assert.equal(o[1].moved, true);
  assert.equal(o[1].originalStart.toISOString(), "2026-11-16T06:00:00.000Z");
  const occ = [new Date("2026-11-02T06:00:00Z"), new Date("2026-11-09T06:00:00Z")];
  const c = {
    status: "active",
    ownerId: "o",
    actorId: "o",
    occurrenceStart: null as Date | null,
    recurrence: "weekly",
    occurrences: occ,
    alreadyCancelled: false,
    now: new Date("2026-11-01T00:00:00Z"),
    reason: null,
  };
  assert.equal(C.cancelProblem(c), null);
  assert.match(C.cancelProblem({ ...c, status: "cancelled" })!, /already cancelled/);
  assert.match(C.cancelProblem({ ...c, actorId: "x" })!, /organiser/);
  assert.equal(C.cancelProblem({ ...c, occurrenceStart: occ[1] }), null);
  assert.match(
    C.cancelProblem({ ...c, occurrenceStart: new Date("2026-11-03T06:00:00Z") })!,
    /isn't one/,
  );
  assert.match(
    C.cancelProblem({ ...c, occurrenceStart: occ[1], alreadyCancelled: true })!,
    /already cancelled/,
  );
  assert.match(
    C.cancelProblem({ ...c, occurrenceStart: occ[0], recurrence: "none" })!,
    /doesn't repeat/,
  );
  const m = {
    status: "active",
    ownerId: "o",
    actorId: "o",
    recurrence: "weekly",
    occurrenceStart: occ[1] as Date | null,
    occurrences: occ,
    newStartsAt: h(48),
    newEndsAt: h(49),
    now,
    busy: [] as { start: Date; end: Date }[],
  };
  assert.equal(C.moveProblem(m), null);
  assert.match(C.moveProblem({ ...m, newEndsAt: h(47) })!, /end after/);
  assert.match(C.moveProblem({ ...m, newStartsAt: h(-5), newEndsAt: h(-4) })!, /future/);
  assert.match(C.moveProblem({ ...m, busy: [{ start: h(48.5), end: h(50) }] })!, /clashes/);
  assert.match(C.moveProblem({ ...m, status: "cancelled" })!, /cancelled/);
  assert.match(
    C.moveProblem({ ...m, occurrenceStart: new Date("2026-11-04T06:00:00Z") })!,
    /isn't one/,
  );
});
test("CAL015: feed tokens are random, hashed and revocable; scopes filter events", () => {
  const a = C.newFeedToken(),
    b = C.newFeedToken();
  assert.notEqual(a, b);
  assert.ok(a.length >= 32);
  assert.equal(C.hashToken(a).length, 64);
  assert.equal(C.hashToken(a), C.hashToken(a));
  assert.notEqual(C.hashToken(a), C.hashToken(b));
  assert.equal(C.tokenUsable({ revokedAt: null }), true);
  assert.equal(C.tokenUsable({ revokedAt: now }), false);
  assert.equal(C.tokenUsable(null), false);
  assert.equal(C.feedProblem({ label: "Phone", activeTokens: 1, scope: "all" }), null);
  assert.match(C.feedProblem({ label: null, activeTokens: 5, scope: "all" })!, /five/);
  assert.match(C.feedProblem({ label: null, activeTokens: 0, scope: "x" })!, /Scope/);
  assert.match(C.feedProblem({ label: "x".repeat(61), activeTokens: 0, scope: "all" })!, /label/);
  const ev = [
    { kind: "assignment" },
    { kind: "live_class" },
    { kind: "quiz" },
    { kind: "consultation" },
    { kind: "personal" },
  ];
  assert.deepEqual(
    C.scopeFilter(ev, "deadlines").map((e) => e.kind),
    ["assignment", "quiz"],
  );
  assert.deepEqual(
    C.scopeFilter(ev, "classes").map((e) => e.kind),
    ["live_class", "consultation"],
  );
  assert.equal(C.scopeFilter(ev, "all").length, 5);
});
test("CAL025: calendar sharing and redaction", () => {
  const s = {
    level: "busy",
    ownerId: "a",
    viewerId: "b",
    viewerExists: true,
    existing: false,
    expiresAt: d(30),
    now,
  };
  assert.equal(C.shareProblem(s), null);
  assert.match(C.shareProblem({ ...s, level: "edit" })!, /busy/);
  assert.match(C.shareProblem({ ...s, viewerId: "a" })!, /yourself/);
  assert.match(C.shareProblem({ ...s, viewerExists: false })!, /wasn't found/);
  assert.match(C.shareProblem({ ...s, existing: true })!, /already share/);
  assert.match(C.shareProblem({ ...s, expiresAt: d(-1) })!, /future/);
  assert.match(C.shareProblem({ ...s, expiresAt: d(400) })!, /a year/);
  assert.equal(C.shareActive({ revokedAt: null, expiresAt: null }, now), true);
  assert.equal(C.shareActive({ revokedAt: now, expiresAt: null }, now), false);
  assert.equal(C.shareActive({ revokedAt: null, expiresAt: d(-1) }, now), false);
  const e = {
    title: "Meeting with HR",
    location: "Room 4",
    detail: "salary review",
    kind: "personal",
  };
  assert.deepEqual(C.redactFor("busy", e), {
    ...e,
    title: "Busy",
    location: null,
    detail: null,
    withheld: true,
  });
  assert.equal(C.redactFor("full", e), e);
  assert.equal(C.redactFor("owner", e), e);
  assert.equal(
    C.viewerAccess({ viewerId: "a", viewerRole: "TRAINER", ownerId: "a", share: null }),
    "owner",
  );
  assert.equal(
    C.viewerAccess({
      viewerId: "b",
      viewerRole: "TRAINER",
      ownerId: "a",
      share: { level: "busy" },
    }),
    "busy",
  );
  assert.equal(
    C.viewerAccess({
      viewerId: "b",
      viewerRole: "TRAINER",
      ownerId: "a",
      share: { level: "full" },
    }),
    "full",
  );
  assert.equal(
    C.viewerAccess({ viewerId: "b", viewerRole: "PRINCIPAL", ownerId: "a", share: null }),
    null,
    "even the principal needs a share",
  );
});
test("CAL010/004: assessment event reminders and quiz deadline states", () => {
  const as = [
    {
      id: "q1",
      title: "Quiz 1",
      type: "FORMATIVE_QUIZ",
      scheduledAt: null,
      opensAt: h(2),
      closesAt: h(30),
    },
    {
      id: "e1",
      title: "Exam",
      type: "FINAL_EXAM",
      scheduledAt: h(0.5),
      opensAt: null,
      closesAt: null,
    },
    { id: "old", title: "Old", type: "CAT", scheduledAt: h(-5), opensAt: null, closesAt: h(-1) },
  ];
  const ev = C.assessmentEvents(as, now);
  assert.deepEqual(
    ev.map((e) => [e.assessmentId, e.kind]),
    [
      ["e1", "opens"],
      ["q1", "opens"],
      ["q1", "closes"],
    ],
  );
  assert.deepEqual(
    C.dueEventReminders(ev, now, new Set()).map((r) => [r.assessmentId, r.kind, r.offsetMinutes]),
    [
      ["e1", "opens", 60],
      ["q1", "opens", 1440],
    ],
    "nearest offset only, per event",
  );
  const later = new Date(now.getTime() + 29 * 3_600_000);
  const r2 = C.dueEventReminders(C.assessmentEvents(as, later), later, new Set());
  assert.deepEqual(
    r2.map((r) => [r.assessmentId, r.offsetMinutes]),
    [["q1", 60]],
  );
  assert.equal(
    C.dueEventReminders(ev, now, new Set(["e1:opens:60", "q1:opens:1440"])).length,
    0,
    "already created",
  );
  assert.equal(
    C.dueEventReminders(ev, now, new Set(), [20]).length,
    0,
    "nothing within 20 minutes",
  );
  const st = (o: object) =>
    C.quizDeadlineState({
      closesAt: h(48),
      opensAt: null,
      now,
      attemptsUsed: 0,
      maxAttempts: 2,
      taken: false,
      ...o,
    });
  assert.equal(st({}).state, "open");
  assert.equal(st({ closesAt: h(10) }).state, "closing_soon");
  assert.equal(st({ closesAt: h(-1) }).state, "closed");
  assert.equal(st({ closesAt: h(-1), taken: true }).state, "completed");
  assert.equal(st({ opensAt: h(5) }).state, "not_open");
  assert.equal(st({ attemptsUsed: 2 }).state, "attempts_used");
  assert.equal(st({ taken: true, maxAttempts: null }).state, "completed");
  assert.equal(st({ closesAt: null }).hoursLeft, null);
});
test("CAL020: the master timetable finds trainer double-booking and lays out the week", () => {
  const e = (
    id: string,
    trainer: string | null,
    day: number,
    s: string,
    en: string,
    mode = "live",
  ) => ({
    id,
    courseId: "c" + id,
    courseTitle: "C" + id,
    trainerUserId: trainer,
    trainerName: trainer,
    dayOfWeek: day,
    startTime: s,
    endTime: en,
    mode,
  });
  const clashes = C.timetableClashes([
    e("1", "t1", 1, "09:00", "11:00"),
    e("2", "t1", 1, "10:30", "12:00"),
    e("3", "t1", 1, "11:00", "12:00"),
    e("4", "t2", 1, "10:00", "11:00"),
    e("5", "t1", 2, "10:00", "11:00"),
    e("6", "t1", 1, "09:30", "10:30", "recorded_release"),
    e("7", null, 1, "09:00", "11:00"),
  ]);
  assert.deepEqual(
    clashes.map((c) => [c.a, c.b]),
    [
      ["1", "2"],
      ["2", "3"],
    ],
  );
  const g = C.weeklyGrid([
    e("a", "t", 0, "09:00", "10:00"),
    e("b", "t", 1, "14:00", "15:00"),
    e("c", "t", 1, "08:00", "09:00"),
  ]);
  assert.equal(g[0].dayOfWeek, 1);
  assert.deepEqual(
    g[0].entries.map((x) => x.id),
    ["c", "b"],
  );
  assert.equal(g[6].dayOfWeek, 0);
  assert.equal(
    C.busyBlocks(
      [
        { start: h(1), end: h(2) },
        { start: h(-5), end: h(-4) },
      ],
      now,
      h(5),
    ).length,
    1,
  );
});
