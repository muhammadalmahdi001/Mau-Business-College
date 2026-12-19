import test from "node:test";
import assert from "node:assert/strict";
import * as T from "../src/lib/a34-trn-rules.ts";
const now = new Date("2026-11-10T09:00:00Z");
const d = (days: number) => new Date(now.getTime() + days * 86_400_000);
const h = (hrs: number) => new Date(now.getTime() + hrs * 3_600_000);

test("TRN003: classes are grouped by status and role", () => {
  const c = (o: object) => ({
    courseId: "c",
    title: "B",
    role: "LEAD",
    unitTitle: "U",
    students: 10,
    startDate: d(-30),
    endDate: d(30),
    archived: false,
    published: true,
    ungraded: 2,
    nextSessionAt: null,
    ...o,
  });
  assert.equal(T.classStatus(c({}) as never, now), "running");
  assert.equal(T.classStatus(c({ startDate: d(5) }) as never, now), "upcoming");
  assert.equal(T.classStatus(c({ endDate: d(-1) }) as never, now), "finished");
  assert.equal(T.classStatus(c({ published: false }) as never, now), "draft");
  assert.equal(T.classStatus(c({ archived: true }) as never, now), "archived");
  const g = T.groupClasses(
    [
      c({ title: "Z" }),
      c({ title: "A", role: "COVER" }),
      c({ archived: true, students: 99, ungraded: 9 }),
      c({ role: "GUEST", ungraded: 7 }),
    ] as never,
    now,
  );
  assert.deepEqual(
    [g.total, g.running.length, g.archived.length, g.students, g.ungraded, g.asLead, g.covering],
    [4, 3, 1, 30, 4, 2, 1],
  );
  assert.equal(g.running[0].title, "A");
});
test("TRN012/050: exam permission and sensitive-record grants", () => {
  const base = {
    requireGrant: true,
    assessmentType: "FINAL_EXAM",
    role: "TRAINER",
    grants: [] as never[],
    courseId: "c1",
  };
  assert.match(T.examCreationProblem(base)!, /needs permission/);
  assert.equal(T.examCreationProblem({ ...base, requireGrant: false }), null);
  assert.equal(T.examCreationProblem({ ...base, assessmentType: "FORMATIVE_QUIZ" }), null);
  assert.equal(T.examCreationProblem({ ...base, role: "EXAMINATION_OFFICER" }), null);
  const g = (o: object) => ({ permission: "exam.create", courseId: null, revokedAt: null, ...o });
  assert.equal(T.examCreationProblem({ ...base, grants: [g({})] as never }), null);
  assert.equal(T.examCreationProblem({ ...base, grants: [g({ courseId: "c1" })] as never }), null);
  assert.ok(T.examCreationProblem({ ...base, grants: [g({ courseId: "c2" })] as never }));
  assert.ok(T.examCreationProblem({ ...base, grants: [g({ revokedAt: now })] as never }));
  assert.match(
    T.permissionGrantProblem({
      permission: "exam.create",
      granterRole: "TRAINER",
      targetRole: "TRAINER",
      reason: null,
    })!,
    /Only the examination office/,
  );
  assert.match(
    T.permissionGrantProblem({
      permission: "x",
      granterRole: "SUPER_ADMIN",
      targetRole: "TRAINER",
      reason: null,
    })!,
    /Unknown/,
  );
  assert.match(
    T.permissionGrantProblem({
      permission: "grades.override",
      granterRole: "DEPARTMENT_HEAD",
      targetRole: "TRAINER",
      reason: null,
    })!,
    /registry or principal/,
  );
  assert.equal(
    T.permissionGrantProblem({
      permission: "exam.create",
      granterRole: "EXAMINATION_OFFICER",
      targetRole: "TRAINER",
      reason: null,
    }),
    null,
  );
  const s = {
    recordType: "accommodation",
    reason: "Needs to adapt the exam room layout.",
    expiresAt: d(7),
    now,
    granterRole: "REGISTRAR",
  };
  assert.equal(T.sensitiveGrantProblem(s), null);
  assert.match(T.sensitiveGrantProblem({ ...s, reason: "short" })!, /reason/);
  assert.match(T.sensitiveGrantProblem({ ...s, expiresAt: d(40) })!, /at most 30/);
  assert.match(T.sensitiveGrantProblem({ ...s, expiresAt: d(-1) })!, /future/);
  assert.match(T.sensitiveGrantProblem({ ...s, granterRole: "TRAINER" })!, /can't grant/);
  assert.match(
    T.sensitiveGrantProblem({ ...s, recordType: "finance", granterRole: "DEPARTMENT_HEAD" })!,
    /registry or principal/,
  );
  const gr = { recordType: "accommodation", studentId: "s1", expiresAt: d(2), revokedAt: null };
  assert.equal(
    T.sensitiveAllowed({ recordType: "accommodation", studentId: "s1", now, grants: [gr] }),
    true,
  );
  assert.equal(
    T.sensitiveAllowed({ recordType: "accommodation", studentId: "s2", now, grants: [gr] }),
    false,
  );
  assert.equal(
    T.sensitiveAllowed({
      recordType: "accommodation",
      studentId: "s2",
      now,
      grants: [{ ...gr, studentId: null }],
    }),
    true,
  );
  assert.equal(
    T.sensitiveAllowed({
      recordType: "accommodation",
      studentId: "s1",
      now,
      grants: [{ ...gr, expiresAt: d(-1) }],
    }),
    false,
  );
  assert.equal(
    T.sensitiveAllowed({
      recordType: "support_referral",
      studentId: "s9",
      now,
      ownReferral: true,
      grants: [],
    }),
    true,
  );
  assert.equal(
    T.sensitiveAllowed({ recordType: "welfare", studentId: "s1", now, grants: [gr] }),
    false,
  );
});
test("TRN015: scaling a guide template to a different total keeps every item above zero and sums exactly", () => {
  const items = [
    { text: "A", marks: 5 },
    { text: "B", marks: 3 },
    { text: "C", marks: 2 },
  ];
  assert.equal(T.scaleTemplate(items, 10).items, items);
  const s = T.scaleTemplate(items, 25);
  assert.equal(s.problem, null);
  assert.equal(
    s.items.reduce((a, b) => a + b.marks, 0),
    25,
  );
  assert.ok(s.items.every((i) => i.marks > 0));
  const odd = T.scaleTemplate(items, 7);
  assert.equal(
    odd.items.reduce((a, b) => a + b.marks, 0),
    7,
  );
  assert.match(T.scaleTemplate([], 10).problem!, /no items/);
  assert.match(
    T.scaleTemplate(
      [
        { text: "x", marks: 1 },
        { text: "y", marks: 1 },
        { text: "z", marks: 1 },
      ],
      1,
    ).problem ?? "",
    /no marks|^$/,
  );
});
test("TRN021: bulk grading plan previews, skips and applies the late penalty", () => {
  const o = {
    score: 80,
    totalMarks: 100,
    lateMode: "PENALTY",
    overwrite: false,
    waiveLatePenalty: false,
    rubric: false,
    competency: false,
  };
  assert.equal(T.bulkOptionsProblem(o), null);
  assert.match(T.bulkOptionsProblem({ ...o, rubric: true })!, /rubric/);
  assert.match(T.bulkOptionsProblem({ ...o, competency: true })!, /Competency/);
  assert.match(T.bulkOptionsProblem({ ...o, score: 120 })!, /more than 100/);
  assert.match(T.bulkOptionsProblem({ ...o, score: -1 })!, /zero or more/);
  const s = (id: string, x: object = {}) => ({
    id,
    studentUserId: "u" + id,
    score: null,
    isLate: false,
    latePenaltyPct: null,
    isDraft: false,
    gradedAt: null,
    groupId: null,
    submitted: true,
    ...x,
  });
  const p = T.bulkGradePlan(
    [
      s("1"),
      s("2", { isLate: true, latePenaltyPct: 10 }),
      s("3", { gradedAt: now, score: 50 }),
      s("4", { isDraft: true }),
      s("5", { groupId: "g" }),
      s("6", { groupId: "g" }),
    ] as never,
    o,
  );
  assert.deepEqual([p.willGrade, p.willSkip], [3, 3]);
  assert.equal(p.rows[1].after, 72);
  assert.equal(p.rows[2].reason, "already graded");
  assert.equal(p.rows[5].reason, "group already covered");
  assert.deepEqual([p.lowest, p.highest], [72, 80]);
  const ow = T.bulkGradePlan([s("3", { gradedAt: now, score: 50 })] as never, {
    ...o,
    overwrite: true,
  });
  assert.equal(ow.overwriting, 1);
  assert.equal(
    T.bulkGradePlan([s("2", { isLate: true, latePenaltyPct: 10 })] as never, {
      ...o,
      waiveLatePenalty: true,
    }).rows[0].after,
    80,
  );
});
test("TRN024: grade change requests", () => {
  const ok = {
    reasonCategory: "marking_error",
    reason: "Question 3 was marked against the wrong key.",
    oldScore: 40,
    newScore: 46,
    totalMarks: 100,
  };
  assert.equal(T.gradeChangeProblem(ok), null);
  assert.match(T.gradeChangeProblem({ ...ok, reasonCategory: "x" })!, /Choose a reason/);
  assert.match(T.gradeChangeProblem({ ...ok, reason: "short" })!, /20 characters/);
  assert.match(T.gradeChangeProblem({ ...ok, newScore: 101 })!, /between 0 and 100/);
  assert.match(T.gradeChangeProblem({ ...ok, newScore: 40 })!, /same/);
  assert.deepEqual(
    T.requestAgeing(
      [
        { status: "pending", createdAt: d(-8) },
        { status: "pending", createdAt: d(-1) },
        { status: "approved", createdAt: d(-30) },
      ],
      now,
    ),
    { pending: 2, oldestDays: 8, overSla: 1 },
  );
});
test("TRN027: moderation state machine", () => {
  const a = (action: string, m: number) => ({
    action,
    createdAt: new Date(now.getTime() + m * 60000),
  });
  assert.deepEqual(T.postState([a("hide", 0), a("lock", 1)]), { hidden: true, locked: true });
  assert.deepEqual(T.postState([a("hide", 0), a("unhide", 5), a("lock", 1), a("unlock", 6)]), {
    hidden: false,
    locked: false,
  });
  assert.deepEqual(
    T.postState([a("unhide", 5), a("hide", 0)]),
    { hidden: false, locked: false },
    "ordered by time",
  );
  const st = { hidden: false, locked: false };
  assert.equal(
    T.moderationProblem({
      action: "hide",
      state: st,
      reason: "Personal attack on a classmate",
      isRoot: false,
    }),
    null,
  );
  assert.match(
    T.moderationProblem({ action: "hide", state: st, reason: "no", isRoot: false })!,
    /reason/,
  );
  assert.match(
    T.moderationProblem({
      action: "hide",
      state: { ...st, hidden: true },
      reason: "already",
      isRoot: false,
    })!,
    /already hidden/,
  );
  assert.match(
    T.moderationProblem({ action: "unhide", state: st, reason: null, isRoot: false })!,
    /not hidden/,
  );
  assert.match(
    T.moderationProblem({ action: "lock", state: st, reason: "Thread is closed", isRoot: false })!,
    /first post/,
  );
  assert.match(
    T.moderationProblem({ action: "unlock", state: st, reason: null, isRoot: true })!,
    /not locked/,
  );
  assert.match(
    T.moderationProblem({ action: "delete", state: st, reason: null, isRoot: true })!,
    /Choose/,
  );
  assert.equal(T.visibleBody("x", true, false, false), null);
  assert.equal(T.visibleBody("x", true, true, false), "x");
  assert.equal(T.visibleBody("x", true, false, true), "x");
  assert.equal(T.flagProblem("spam"), null);
  assert.match(T.flagProblem("meh")!, /Choose/);
});
test("TRN030: learning-support referrals", () => {
  const ok = {
    category: "wellbeing",
    reason: "Missing classes and seems withdrawn since week 3.",
    urgency: "normal",
    openForStudent: 0,
  };
  assert.equal(T.referralProblem(ok), null);
  assert.match(T.referralProblem({ ...ok, category: "x" })!, /Choose a category/);
  assert.match(T.referralProblem({ ...ok, reason: "x" })!, /20 characters/);
  assert.match(T.referralProblem({ ...ok, openForStudent: 3 })!, /three open/);
  assert.match(T.referralProblem({ ...ok, urgency: "now" })!, /normal or urgent/);
  assert.equal(T.referralTransitionProblem("open", "acknowledged", null), null);
  assert.match(T.referralTransitionProblem("closed", "open", null)!, /Unknown|can't move/);
  assert.match(T.referralTransitionProblem("in_progress", "acknowledged", null)!, /can't move/);
  assert.match(T.referralTransitionProblem("open", "closed", "ok")!, /outcome/);
  assert.equal(
    T.referralTransitionProblem("open", "closed", "Referred to the study-skills workshop."),
    null,
  );
  assert.equal(
    T.referralBreaches(
      [
        { status: "open", urgency: "urgent", createdAt: h(-30) },
        { status: "open", urgency: "normal", createdAt: h(-30) },
        { status: "closed", urgency: "urgent", createdAt: h(-90) },
      ],
      now,
    ),
    1,
  );
});
test("TRN036: workload overview", () => {
  const w = T.workloadOverview({
    courses: [
      { courseId: "a", title: "A", students: 40, ungraded: 60, weeks: 10, liveHours: 20 },
      { courseId: "b", title: "B", students: 10, ungraded: 0, weeks: 10, liveHours: 0 },
    ],
    consultationHoursBooked: 4,
    referralsOpen: 2,
    capacityHoursPerWeek: 20,
  });
  assert.equal(w.courses[0].courseId, "a");
  assert.equal(w.courses[0].markingHours, 15);
  assert.equal(w.courses[0].estimatedHours, 15 + 20 + 15 + 20);
  assert.equal(w.totals.students, 50);
  assert.ok(["balanced", "full", "overloaded", "light"].includes(w.band));
  assert.equal(
    T.workloadOverview({
      courses: [],
      consultationHoursBooked: 0,
      referralsOpen: 0,
      capacityHoursPerWeek: 20,
    }).band,
    "light",
  );
  const cmp = T.workloadComparison([
    { userId: "a", loadPercent: 130 },
    { userId: "b", loadPercent: 30 },
    { userId: "c", loadPercent: 80 },
  ]);
  assert.deepEqual([cmp.average, cmp.overloaded, cmp.light, cmp.spread], [80, ["a"], ["b"], 100]);
});
test("TRN038: consultation slots and bookings", () => {
  const slot = {
    startsAt: h(5),
    endsAt: h(5.5),
    now,
    mode: "online",
    location: null,
    existing: [] as never[],
  };
  assert.equal(T.slotProblem(slot), null);
  assert.match(T.slotProblem({ ...slot, mode: "x" })!, /Mode/);
  assert.match(T.slotProblem({ ...slot, endsAt: h(5.05) })!, /10 to 120/);
  assert.match(T.slotProblem({ ...slot, startsAt: h(0.5), endsAt: h(1) })!, /an hour/);
  assert.match(
    T.slotProblem({ ...slot, startsAt: d(70), endsAt: new Date(d(70).getTime() + 1800000) })!,
    /60 days/,
  );
  assert.match(T.slotProblem({ ...slot, mode: "in_person" })!, /where/);
  assert.match(
    T.slotProblem({ ...slot, existing: [{ startsAt: h(5.25), endsAt: h(6) }] })!,
    /overlaps/,
  );
  assert.equal(
    T.slotProblem({ ...slot, existing: [{ startsAt: h(5.5), endsAt: h(6) }] }),
    null,
    "back-to-back is fine",
  );
  const bk = {
    slot: { status: "open", startsAt: h(5) },
    now,
    slotTaken: false,
    topic: "Help with my project",
    studentBookings: [] as never[],
    slotWindow: { startsAt: h(5), endsAt: h(5.5) },
    enrolledWithTrainer: true,
  };
  assert.equal(T.bookingProblem(bk), null);
  assert.match(T.bookingProblem({ ...bk, enrolledWithTrainer: false })!, /teach you/);
  assert.match(T.bookingProblem({ ...bk, slotTaken: true })!, /just been booked/);
  assert.match(T.bookingProblem({ ...bk, slot: { status: "open", startsAt: h(1) } })!, /2 hours/);
  assert.match(T.bookingProblem({ ...bk, topic: "hi" })!, /discuss/);
  assert.match(
    T.bookingProblem({ ...bk, studentBookings: [{ startsAt: h(5.2), endsAt: h(5.7) }] })!,
    /already have/,
  );
  assert.match(
    T.bookingProblem({
      ...bk,
      studentBookings: [
        { startsAt: h(9), endsAt: h(9.5) },
        { startsAt: h(10), endsAt: h(10.5) },
        { startsAt: h(11), endsAt: h(11.5) },
      ],
    })!,
    /three/,
  );
  assert.match(T.cancelProblem(h(2), now, true)!, /4 hours/);
  assert.equal(T.cancelProblem(h(2), now, false), null);
  assert.equal(T.cancelProblem(h(8), now, true), null);
});
test("TRN040: calendar merge finds clashes and produces valid ICS", () => {
  const ev = (uid: string, s: number, e: number, kind: string = "exam") => ({
    uid,
    kind,
    title: `T ${uid}, with; chars`,
    startsAt: h(s),
    endsAt: h(e),
    location: "Room 1",
  });
  const m = T.mergeCalendar([
    [ev("b", 3, 5)] as never,
    [ev("a", 1, 2), ev("c", 4, 6, "consultation")] as never,
  ]);
  assert.deepEqual(
    m.events.map((e) => e.uid),
    ["a", "b", "c"],
  );
  assert.deepEqual(m.clashes, [{ a: "b", b: "c" }]);
  const ics = T.calendarIcs(m.events as never, now);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 3);
  assert.match(ics, /SUMMARY:T a\\, with\\; chars/);
  assert.match(ics, /UID:a@measur/);
  assert.match(ics, /DTSTART:20261110T100000Z/);
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
});
test("TRN042: backup checksum is stable and detects tampering", () => {
  const b = {
    format: "measur-course-backup/1",
    course: { id: "c", title: "T" },
    modules: [{ title: "M", lessons: [{ title: "L" }] }],
    assignments: [],
    assessments: [],
  };
  assert.equal(
    T.checksumOf(b),
    T.checksumOf(
      JSON.parse(
        JSON.stringify({
          assessments: [],
          assignments: [],
          modules: b.modules,
          course: { title: "T", id: "c" },
          format: b.format,
        }),
      ),
    ),
  );
  const sum = T.checksumOf(b);
  assert.deepEqual(T.verifyBundle(b, sum), { ok: true, problem: null });
  assert.match(T.verifyBundle({ ...b, course: { id: "c", title: "X" } }, sum).problem!, /checksum/);
  assert.match(T.verifyBundle({ format: "v2" }, sum).problem!, /format/);
  assert.match(T.verifyBundle(null, sum).problem!, /empty/);
  assert.match(
    T.verifyBundle({ format: b.format, course: {} }, sum).problem!,
    /no course or modules/,
  );
  assert.deepEqual(T.bundleSummary(b as never), {
    modules: 1,
    lessons: 1,
    assignments: 0,
    assessments: 0,
  });
  assert.equal(
    T.stable({ b: 1, a: undefined, c: new Date("2026-01-01T00:00:00Z") }),
    '{"b":1,"c":"2026-01-01T00:00:00.000Z"}',
  );
});
test("TRN043: evaluation review hides small samples and flags problems", () => {
  const r = (type: string, rating: number, comment: string | null = null, m = 0) => ({
    type,
    rating,
    comment,
    createdAt: new Date(now.getTime() + m * 30 * 86400000),
  });
  const few = T.evaluationReview([r("course", 5), r("course", 4)], 3);
  assert.deepEqual(
    [few.course.enough, few.course.average, few.flags],
    [false, null, ["too_few_responses_to_report"]],
  );
  const bad = T.evaluationReview(
    [
      r("course", 1, "poor"),
      r("course", 2),
      r("course", 2),
      r("course", 5),
      r("trainer", 2),
      r("trainer", 2),
      r("trainer", 2),
    ],
    3,
  );
  assert.equal(bad.course.average, 2.5);
  assert.deepEqual(bad.course.distribution, [1, 2, 0, 0, 1]);
  assert.equal(bad.comments, 1);
  assert.deepEqual(bad.flags.sort(), [
    "low_course_rating",
    "low_trainer_rating",
    "many_low_scores",
  ]);
  const t = T.evaluationTrend(
    [
      r("course", 2, null, 0),
      r("course", 2, null, 0),
      r("course", 2, null, 0),
      r("course", 4, null, 2),
      r("course", 5, null, 2),
      r("course", 4, null, 2),
      r("course", 5, null, 1),
    ],
    3,
  );
  assert.equal(t.direction, "improving");
  assert.equal(t.months.length, 2);
  assert.match(T.replyProblem("short")!, /20 characters/);
  assert.equal(T.replyProblem("Thank you; I will change the pacing of weeks 4 to 6."), null);
});
test("TRN044: reflections", () => {
  assert.match(T.reflectionProblem({ body: "short", tags: [] })!, /30 characters/);
  assert.match(T.reflectionProblem({ body: "x".repeat(40), tags: ["ok", "bad!tag"] })!, /tags/);
  assert.match(T.reflectionProblem({ body: "x".repeat(40), tags: [], mood: 9 })!, /1 to 5/);
  assert.equal(T.reflectionProblem({ body: "x".repeat(40), tags: ["pacing"], mood: 4 }), null);
  const s = T.reflectionSummary(
    [
      { tags: ["pacing", "Pacing"], mood: 4, createdAt: d(-2) },
      { tags: ["groupwork"], mood: 2, createdAt: d(-50) },
      { tags: [], mood: null, createdAt: d(-1) },
    ],
    now,
  );
  assert.deepEqual(
    [s.entries, s.last30Days, s.averageMood, s.topTags[0], s.nudge],
    [3, 2, 3, { tag: "pacing", count: 2 }, null],
  );
  assert.match(
    T.reflectionSummary([{ tags: [], mood: null, createdAt: d(-90) }], now).nudge!,
    /30 days/,
  );
});
test("TRN045/046: co-trainer permissions, shared tasks and handover", () => {
  assert.equal(T.coTrainerCan("LEAD", "manage_roster"), true);
  assert.equal(T.coTrainerCan("CO_TRAINER", "manage_roster"), false);
  assert.equal(T.coTrainerCan("ASSISTANT", "grade"), false);
  assert.equal(T.coTrainerCan("ASSISTANT", "mark_attendance"), true);
  assert.equal(T.coTrainerCan("GUEST", "collaborate"), false);
  assert.equal(T.coTrainerCan("COVER", "grade"), true);
  assert.equal(T.coTrainerCan("nobody", "view"), false);
  const it = {
    kind: "task",
    body: "Mark the week 3 quiz",
    assignedToUserId: "u2",
    dueAt: d(2),
    now,
    authorRole: "CO_TRAINER" as const,
    assigneeOnCourse: true,
  };
  assert.equal(T.collabItemProblem(it), null);
  assert.match(T.collabItemProblem({ ...it, authorRole: "GUEST" })!, /read but not add/);
  assert.match(T.collabItemProblem({ ...it, kind: "note" })!, /can't be assigned/);
  assert.match(T.collabItemProblem({ ...it, assigneeOnCourse: false })!, /on this course/);
  assert.match(T.collabItemProblem({ ...it, dueAt: d(-1) })!, /past/);
  assert.match(T.collabItemProblem({ ...it, kind: "x" })!, /note or task/);
  const ho = {
    fromUserId: "a",
    toUserId: "b",
    startsAt: d(1),
    endsAt: d(15),
    note: "Week 4 is done; the CAT is due on 20 Nov; Peter needs extra support.",
    now,
    coverIsTrainer: true,
    overlapping: false,
    fromIsLead: true,
  };
  assert.equal(T.handoverProblem(ho), null);
  assert.match(T.handoverProblem({ ...ho, fromIsLead: false })!, /lead trainer/);
  assert.match(T.handoverProblem({ ...ho, toUserId: "a" })!, /different/);
  assert.match(T.handoverProblem({ ...ho, coverIsTrainer: false })!, /active trainer/);
  assert.match(T.handoverProblem({ ...ho, endsAt: d(100) })!, /60 days/);
  assert.match(T.handoverProblem({ ...ho, note: "ok" })!, /40 characters/);
  assert.match(T.handoverProblem({ ...ho, overlapping: true })!, /already covers/);
  assert.match(T.handoverProblem({ ...ho, startsAt: d(-9), endsAt: d(-1) })!, /future/);
  const hv = { status: "scheduled", startsAt: d(-1), endsAt: d(1) };
  assert.equal(T.handoverActive(hv, now), true);
  assert.equal(T.handoverActive({ ...hv, startsAt: d(1), endsAt: d(3) }, now), false);
  assert.equal(T.handoverActive({ ...hv, status: "ended" }, now), false);
  assert.equal(T.handoverShouldEnd({ ...hv, endsAt: d(-0.1) }, now), true);
  assert.equal(T.handoverShouldEnd(hv, now), false);
});
test("TRN047: resource sharing visibility", () => {
  const ok = {
    title: "Lab safety checklist",
    kind: "template",
    url: "https://x.example/a",
    visibility: "department",
    tags: ["safety"],
  };
  assert.equal(T.resourceProblem(ok), null);
  assert.match(T.resourceProblem({ ...ok, title: "x" })!, /title/);
  assert.match(T.resourceProblem({ ...ok, kind: "x" })!, /kind/);
  assert.match(T.resourceProblem({ ...ok, visibility: "world" })!, /Visibility/);
  assert.match(T.resourceProblem({ ...ok, url: null })!, /link or some content/);
  assert.match(T.resourceProblem({ ...ok, url: "ftp://x" })!, /http/);
  const r = { ownerUserId: "o", visibility: "department", archivedAt: null };
  const v = (id: string, role: string, same: boolean) =>
    T.canViewResource(r, { id, role, sameDepartmentAsOwner: same });
  assert.equal(v("o", "TRAINER", false), true);
  assert.equal(v("x", "TRAINER", true), true);
  assert.equal(v("x", "TRAINER", false), false);
  assert.equal(v("x", "STUDENT", true), false);
  assert.equal(v("x", "QA_OFFICER", false), true);
  assert.equal(
    T.canViewResource(
      { ...r, visibility: "private" },
      { id: "x", role: "TRAINER", sameDepartmentAsOwner: true },
    ),
    false,
  );
  assert.equal(
    T.canViewResource(
      { ...r, visibility: "all_trainers" },
      { id: "x", role: "TRAINER", sameDepartmentAsOwner: false },
    ),
    true,
  );
  assert.equal(
    T.canViewResource(
      { ...r, archivedAt: now },
      { id: "x", role: "TRAINER", sameDepartmentAsOwner: true },
    ),
    false,
  );
  assert.equal(T.copyProblem(r, "o", true), "That resource is already yours.");
  assert.match(T.copyProblem(r, "x", false)!, /can't see/);
  assert.equal(T.copyProblem(r, "x", true), null);
});
test("TRN049: activity categories, summary and access", () => {
  assert.deepEqual(
    [
      "ASSIGNMENT_GRADED",
      "exam.assessment.update",
      "COURSE_REVISION_RESTORED",
      "ATTENDANCE_MARKED",
      "LOGIN_SUCCESS",
      "SUPPORT_REFERRAL_CREATED",
      "WHATEVER",
    ].map(T.categoriseAction),
    ["grading", "assessment", "content", "attendance", "access", "support", "other"],
  );
  const s = T.summariseActivity([
    { action: "ASSIGNMENT_GRADED", createdAt: d(0) },
    { action: "ASSIGNMENT_GRADED", createdAt: d(0) },
    { action: "LOGIN_SUCCESS", createdAt: d(-1) },
  ]);
  assert.deepEqual(
    [s.events, s.activeDays, s.byCategory[0], s.topActions[0]],
    [3, 2, { category: "grading", count: 2 }, { action: "ASSIGNMENT_GRADED", count: 2 }],
  );
  assert.equal(
    T.historyAccessProblem({ viewerId: "a", viewerRole: "TRAINER", targetUserId: "a" }),
    null,
  );
  assert.match(
    T.historyAccessProblem({ viewerId: "a", viewerRole: "TRAINER", targetUserId: "b" })!,
    /only your own/,
  );
  assert.equal(
    T.historyAccessProblem({ viewerId: "a", viewerRole: "QA_OFFICER", targetUserId: "b" }),
    null,
  );
});
