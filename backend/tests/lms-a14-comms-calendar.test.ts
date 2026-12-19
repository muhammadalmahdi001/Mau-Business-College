import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAgenda,
  groupByDay,
  occurrences,
  parseHm,
  timetableProblem,
  zonedToUtc,
} from "../src/lib/calendar-agenda.js";
import { buildIcs } from "../src/lib/quickwins.js";
import { inboxRows } from "../src/lib/trainer-student-comms.js";
import { mapInChunks } from "../src/lib/chunks.js";

const TZ = "Africa/Nairobi"; // UTC+3, no daylight saving
const at = (iso: string) => new Date(iso);

// ---- CAL002: class sessions as real instants --------------------------------------------------------------
test("a wall-clock time in the institution's zone becomes the right instant", () => {
  assert.equal(zonedToUtc(2026, 10, 21, 14, 30, TZ).toISOString(), "2026-10-21T11:30:00.000Z");
  assert.equal(zonedToUtc(2026, 10, 21, 0, 30, TZ).toISOString(), "2026-10-20T21:30:00.000Z");
});

test("weekly sessions are expanded in the institution's zone, including one that falls on a different UTC day", () => {
  // Wednesday 2026-10-21 12:00 UTC. A Monday 01:00-02:00 Nairobi session is Sunday 22:00 UTC: its weekday must still be Monday.
  const entry = {
    id: "t1",
    courseId: "c1",
    dayOfWeek: 1,
    startTime: "01:00",
    endTime: "02:00",
    mode: "live",
  };
  const occ = occurrences(entry, at("2026-10-21T12:00:00Z"), 14, TZ);
  assert.deepEqual(
    occ.map((o) => o.start.toISOString()),
    ["2026-10-25T22:00:00.000Z", "2026-11-01T22:00:00.000Z"],
  );
  const wed = {
    id: "t2",
    courseId: "c1",
    dayOfWeek: 3,
    startTime: "08:00",
    endTime: "10:00",
    mode: "live",
  };
  // today's session is still listed while it is running, and dropped once it has ended
  assert.equal(occurrences(wed, at("2026-10-21T06:30:00Z"), 0, TZ).length, 1); // 09:30 Nairobi
  assert.equal(occurrences(wed, at("2026-10-21T08:00:00Z"), 0, TZ).length, 0); // 11:00 Nairobi
});

test("timetable entries are validated: 24-hour times, end after start, a real weekday", () => {
  assert.equal(timetableProblem({ dayOfWeek: 1, startTime: "08:00", endTime: "10:00" }), null);
  assert.equal(
    timetableProblem({ dayOfWeek: 1, startTime: "25:99", endTime: "26:00" }),
    "Use 24-hour times such as 14:30.",
  );
  assert.equal(
    timetableProblem({ dayOfWeek: 1, startTime: "9:00", endTime: "10:00" }),
    "Use 24-hour times such as 14:30.",
  );
  assert.equal(
    timetableProblem({ dayOfWeek: 1, startTime: "10:00", endTime: "10:00" }),
    "A session must end after it starts.",
  );
  assert.equal(
    timetableProblem({ dayOfWeek: 7, startTime: "08:00", endTime: "10:00" }),
    "Choose a day of the week.",
  );
  assert.deepEqual(parseHm("07:05"), { h: 7, m: 5 });
});

// ---- CAL003 / CAL005: deadlines, exams, live classes in one agenda -----------------------------------------
test("the agenda merges classes, deadlines, exams, live classes and college dates in time order", () => {
  const now = at("2026-10-21T06:00:00Z");
  const items = buildAgenda(
    {
      timetable: [
        {
          id: "t1",
          courseId: "c1",
          courseTitle: "Accounting",
          dayOfWeek: 3,
          startTime: "10:00",
          endTime: "12:00",
          mode: "live",
        },
      ],
      assignments: [
        {
          id: "a1",
          title: "Ledger task",
          courseTitle: "Accounting",
          dueAt: at("2026-10-23T20:59:00Z"),
          submitted: false,
        },
        {
          id: "a2",
          title: "Far away",
          courseTitle: "Accounting",
          dueAt: at("2027-03-01T00:00:00Z"),
          submitted: false,
        },
      ],
      exams: [
        {
          assessmentId: "e1",
          title: "CAT 1",
          courseTitle: "Accounting",
          startsAt: at("2026-10-22T06:00:00Z"),
          endsAt: at("2026-10-22T08:00:00Z"),
          status: "upcoming",
        },
        {
          assessmentId: "e2",
          title: "Old CAT",
          courseTitle: "Accounting",
          startsAt: at("2026-09-01T06:00:00Z"),
          endsAt: at("2026-09-01T08:00:00Z"),
          status: "done",
        },
        {
          assessmentId: "e3",
          title: "Closed CAT",
          courseTitle: "Accounting",
          startsAt: at("2026-10-20T06:00:00Z"),
          endsAt: at("2026-10-20T08:00:00Z"),
          status: "closed",
        },
      ],
      liveClasses: [
        {
          id: "l1",
          title: "Revision",
          courseTitle: "Accounting",
          scheduledAt: at("2026-10-22T13:00:00Z"),
          durationMinutes: 60,
          status: "SCHEDULED",
        },
        {
          id: "l2",
          title: "Cancelled",
          courseTitle: "Accounting",
          scheduledAt: at("2026-10-22T14:00:00Z"),
          durationMinutes: 60,
          status: "CANCELLED",
        },
      ],
      academic: [
        {
          id: "x1",
          title: "Mid-term break",
          startDate: at("2026-10-26T00:00:00Z"),
          endDate: at("2026-10-30T00:00:00Z"),
          type: "holiday",
        },
      ],
    },
    now,
    6,
    TZ,
  );
  assert.deepEqual(
    items.map((i) => [i.kind, i.title]),
    [
      ["class", "Accounting"],
      ["exam", "CAT 1"],
      ["live_class", "Revision"],
      ["deadline", "Due: Ledger task"],
      ["academic", "Mid-term break"],
    ],
  );
  assert.equal(items[0].startsAt.toISOString(), "2026-10-21T07:00:00.000Z");
  assert.equal(items.find((i) => i.kind === "academic")?.allDay, true);
  // over a month the weekly class repeats: today (07:00Z, still to come) plus the next four Wednesdays
  const month = buildAgenda(
    {
      timetable: [
        {
          id: "t1",
          courseId: "c1",
          courseTitle: "Accounting",
          dayOfWeek: 3,
          startTime: "10:00",
          endTime: "12:00",
          mode: "live",
        },
      ],
      assignments: [],
      exams: [],
      liveClasses: [],
      academic: [],
    },
    now,
    30,
    TZ,
  );
  assert.equal(month.length, 5);
});

test("a handed-in deadline is marked done, and days group by the institution's calendar day", () => {
  const items = buildAgenda(
    {
      timetable: [],
      exams: [],
      liveClasses: [],
      academic: [],
      assignments: [
        {
          id: "a1",
          title: "Essay",
          courseTitle: "Law",
          dueAt: at("2026-10-22T21:30:00Z"),
          submitted: true,
        },
      ], // 00:30 on the 23rd in Nairobi
    },
    at("2026-10-21T00:00:00Z"),
    30,
    TZ,
  );
  assert.equal(items[0].done, true);
  assert.equal(groupByDay(items, TZ)[0].date, "2026-10-23");
});

// ---- CAL024: the export ---------------------------------------------------------------------------------------------
test("the calendar export defines its time zone, and carries deadlines, exams and live classes as timed events", () => {
  const ics = buildIcs({
    name: "Amina",
    now: at("2026-10-21T06:00:00Z"),
    timetable: [
      {
        uid: "t1",
        title: "Accounting",
        dayOfWeek: 3,
        startTime: "10:00",
        endTime: "12:00",
        mode: "live",
      },
    ],
    events: [],
    timed: [
      {
        uid: "as-1",
        title: "Due: Ledger, task",
        start: at("2026-10-23T20:29:00Z"),
        end: at("2026-10-23T20:59:00Z"),
        description: "Accounting",
      },
      { uid: "ex-1", title: "CAT 1", start: at("2026-10-22T06:00:00Z"), end: null },
    ],
  });
  assert.match(ics, /BEGIN:VTIMEZONE\r\nTZID:Africa\/Nairobi/);
  assert.match(ics, /TZOFFSETTO:\+0300/);
  assert.match(ics, /DTSTART:20261023T202900Z/);
  assert.match(ics, /SUMMARY:Due: Ledger\\, task/); // commas escaped
  assert.match(ics, /UID:ex-1@kvbdtc[\s\S]*DTEND:20261022T063000Z/); // no end -> 30 minutes
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 3);
  // no timetable -> no zone block needed
  assert.doesNotMatch(
    buildIcs({ name: "x", timetable: [], events: [], now: at("2026-10-21T06:00:00Z") }),
    /VTIMEZONE/,
  );
});

// ---- COM007 / COM008: inbox ----------------------------------------------------------------------------------------------
test("the inbox is one row per partner, newest conversation first, with unread counts", () => {
  const m = (id: string, from: string, to: string, iso: string, readAt: Date | null = null) => ({
    id,
    senderId: from,
    recipientId: to,
    body: id,
    sentAt: at(iso),
    readAt,
  });
  const rows = inboxRows(
    [
      m("1", "me", "bea", "2026-10-20T08:00:00Z"),
      m("2", "bea", "me", "2026-10-20T09:00:00Z"),
      m("3", "cy", "me", "2026-10-20T10:00:00Z"),
      m("4", "me", "cy", "2026-10-19T10:00:00Z"),
    ],
    "me",
    new Map([
      ["cy", 2],
      ["bea", 1],
    ]),
  );
  assert.deepEqual(
    rows.map((r) => [r.partnerId, r.lastMessage.id, r.unread]),
    [
      ["cy", "3", 2],
      ["bea", "2", 1],
    ],
  );
  assert.deepEqual(inboxRows([], "me", new Map()), []);
});

// ---- broadcast chunking ---------------------------------------------------------------------------------------------------
test("a long list is processed a few at a time, in order", async () => {
  let running = 0,
    peak = 0;
  const out = await mapInChunks(
    Array.from({ length: 45 }, (_, i) => i),
    20,
    async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 2));
      running--;
      return n * 2;
    },
  );
  assert.equal(peak, 20);
  assert.deepEqual(out.slice(0, 3), [0, 2, 4]);
  assert.equal(out.length, 45);
  assert.deepEqual(await mapInChunks([], 20, async (x) => x), []);
});

// ---- CER008 / CER009 / CER010 / CER011 / CER017: certificates -----------------------------------------------------------------
import {
  authenticity,
  certificateIssueProblem,
  revokeProblem,
  withVersions,
} from "../src/lib/certificate-rules.js";
import { generateDocumentId, signDocument, verifyDocument } from "../src/lib/credentials.js";

test("a certificate is issued only to a graduate who holds no live certificate (CER008)", () => {
  assert.equal(certificateIssueProblem({ academicStatus: "ACTIVE" }, [])?.status, 400);
  assert.equal(certificateIssueProblem({ academicStatus: "GRADUATED" }, []), null);
  const dup = certificateIssueProblem({ academicStatus: "GRADUATED" }, [
    { documentId: "CERT-AAAA" },
  ]);
  assert.equal(dup?.status, 409);
  assert.match(dup?.message ?? "", /CERT-AAAA/);
});

test("document ids are unique-looking and carry the document kind (CER009)", () => {
  const ids = new Set(Array.from({ length: 500 }, () => generateDocumentId("CERT")));
  assert.equal(ids.size, 500);
  for (const id of ids) assert.match(id, /^CERT-[0-9A-F]{12}$/);
});

test("the stored payload is re-checked against its signature; a tampered or missing payload is reported honestly (CER011/CER017)", () => {
  const payload = {
    documentId: "CERT-1",
    fullName: "Amina Otieno",
    programme: "Accounting",
    issuedAt: "2026-10-20T08:00:00.000Z",
  };
  const sig = signDocument(payload);
  const text = JSON.stringify(payload);
  assert.equal(authenticity(text, sig, verifyDocument), true);
  assert.equal(
    authenticity(JSON.stringify({ ...payload, fullName: "Someone Else" }), sig, verifyDocument),
    false,
  );
  assert.equal(authenticity(text, "not-a-signature", verifyDocument), false);
  assert.equal(authenticity("{broken", sig, verifyDocument), false);
  assert.equal(authenticity("[1,2]", sig, verifyDocument), false);
  assert.equal(authenticity(null, sig, verifyDocument), null);
});

test("revoking an unknown document is a 404 and revoking twice is a 409 that keeps the original date", () => {
  assert.equal(revokeProblem(null)?.status, 404);
  assert.equal(revokeProblem({ revoked: false })?.status ?? null, null);
  const again = revokeProblem({ revoked: true, revokedAt: new Date("2026-09-01T00:00:00Z") });
  assert.equal(again?.status, 409);
  assert.match(again?.message ?? "", /2026-09-01/);
});

test("certificate history is numbered oldest first and marks the latest live certificate as current (CER010)", () => {
  const rows = withVersions([
    { id: "b", issuedAt: new Date("2026-09-01T00:00:00Z"), revoked: false },
    { id: "a", issuedAt: new Date("2026-03-01T00:00:00Z"), revoked: true },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.id, r.version, r.current]),
    [
      ["a", 1, false],
      ["b", 2, true],
    ],
  );
  assert.equal(withVersions([{ id: "x", issuedAt: new Date(), revoked: true }])[0].current, false);
});

// ---- COL005: threaded discussions ---------------------------------------------------------------------------------------------
import { threadOrder } from "../src/lib/forum-rules.js";
test("replies sit under the post they answer, oldest first, and an orphaned reply is shown at the top level (COL005)", () => {
  const p = (id: string, parentId: string | null, min: number) => ({
    id,
    parentId,
    createdAt: new Date(Date.UTC(2026, 9, 20, 8, min)),
  });
  const out = threadOrder([
    p("r2", "a", 5),
    p("a", null, 0),
    p("b", null, 1),
    p("r1", "a", 2),
    p("rr", "r1", 3),
    p("orphan", "deleted", 4),
  ]);
  assert.deepEqual(
    out.map((x) => [x.id, x.depth]),
    [
      ["a", 0],
      ["r1", 1],
      ["rr", 2],
      ["r2", 1],
      ["b", 0],
      ["orphan", 0],
    ],
  );
  // a chain deeper than the display limit stays at the limit
  const chain = Array.from({ length: 8 }, (_, i) => p(`c${i}`, i === 0 ? null : `c${i - 1}`, i));
  assert.equal(Math.max(...threadOrder(chain).map((x) => x.depth)), 4);
  assert.equal(threadOrder(chain).length, 8);
  assert.deepEqual(threadOrder([]), []);
  // a post that points at itself cannot loop
  assert.equal(threadOrder([p("x", "x", 0)]).length, 1);
});

// ---- FDB017: improvement action plans -----------------------------------------------------------------------------------------------
import {
  actionSummary,
  checkNewAction,
  orderActions,
  transitionProblem,
} from "../src/lib/improvement-actions.js";
import { checkBadge } from "../src/lib/badge-awards.js";

test("a new action needs a real title, sane lengths and a due date that is neither past nor years away (FDB017)", () => {
  const now = at("2026-10-20T08:00:00Z");
  assert.equal(checkNewAction({ title: "Add worked examples" }, now), null);
  assert.equal(checkNewAction({ title: "  hi " }, now)?.status, 400);
  assert.equal(
    checkNewAction({ title: "Add worked examples", dueDate: at("2026-10-01T00:00:00Z") }, now)
      ?.message,
    "The due date has already passed.",
  );
  assert.equal(
    checkNewAction({ title: "Add worked examples", dueDate: at("2031-01-01T00:00:00Z") }, now)
      ?.status,
    400,
  );
  assert.equal(
    checkNewAction(
      {
        title: "Add worked examples",
        dueDate: at("2026-12-01T00:00:00Z"),
        ownerName: "x".repeat(81),
      },
      now,
    )?.status,
    400,
  );
});

test("closing an action needs an outcome note, and a closed action can only be reopened (FDB017)", () => {
  assert.equal(transitionProblem("OPEN", "IN_PROGRESS"), null);
  assert.equal(
    transitionProblem("IN_PROGRESS", "DONE", "Added three worked examples")?.status ?? null,
    null,
  );
  assert.equal(transitionProblem("OPEN", "DONE")?.status, 400);
  assert.equal(transitionProblem("OPEN", "DROPPED", "  ")?.status, 400);
  assert.equal(transitionProblem("DONE", "DROPPED", "no longer needed")?.status, 409);
  assert.equal(transitionProblem("DONE", "OPEN"), null);
  assert.equal(transitionProblem("OPEN", "OPEN")?.status, 409);
});

test("the plan lists overdue actions first, closed ones last, and reports completion without counting dropped actions (FDB017)", () => {
  const now = at("2026-10-20T08:00:00Z");
  const rows = [
    {
      id: "done",
      status: "DONE",
      dueDate: at("2026-09-01T00:00:00Z"),
      createdAt: at("2026-08-01T00:00:00Z"),
    },
    {
      id: "later",
      status: "OPEN",
      dueDate: at("2026-12-01T00:00:00Z"),
      createdAt: at("2026-09-01T00:00:00Z"),
    },
    {
      id: "late",
      status: "IN_PROGRESS",
      dueDate: at("2026-10-01T00:00:00Z"),
      createdAt: at("2026-09-02T00:00:00Z"),
    },
    { id: "undated", status: "OPEN", dueDate: null, createdAt: at("2026-09-03T00:00:00Z") },
    { id: "dropped", status: "DROPPED", dueDate: null, createdAt: at("2026-09-04T00:00:00Z") },
  ];
  assert.deepEqual(
    orderActions(rows, now).map((r) => r.id),
    ["late", "later", "undated", "dropped", "done"],
  );
  assert.equal(orderActions(rows, now)[0].overdue, true);
  const s = actionSummary(rows, now);
  assert.deepEqual(
    [s.OPEN, s.IN_PROGRESS, s.DONE, s.DROPPED, s.overdue, s.completionPercent],
    [2, 1, 1, 1, 1, 25],
  );
  assert.equal(actionSummary([], now).completionPercent, null);
});

// ---- CER002: badge administration ------------------------------------------------------------------------------------------------------
test("a badge needs a sensible name, cannot duplicate an existing one in any letter case, and defaults its icon (CER002)", () => {
  const ok = checkBadge({ name: "  Team   Player " }, ["Punctual"]);
  assert.ok(ok.ok);
  if (ok.ok)
    assert.deepEqual(ok.value, { name: "Team Player", description: null, iconEmoji: "🏅" });
  assert.equal(checkBadge({ name: "punctual" }, ["Punctual"]).ok, false);
  assert.equal((checkBadge({ name: "x" }, []) as { status: number }).status, 400);
  assert.equal(
    (checkBadge({ name: "Good", iconEmoji: "not an emoji at all" }, []) as { status: number })
      .status,
    400,
  );
  assert.equal(
    (checkBadge({ name: "Good", description: "d".repeat(301) }, []) as { status: number }).status,
    400,
  );
  assert.equal(checkBadge({ name: "Punctual" }, ["Punctual"], "Punctual").ok, true); // editing a badge may keep its own name
});
