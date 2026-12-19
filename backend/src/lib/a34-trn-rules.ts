// A34 — pure rules for the trainer cluster (TRN003,012,015,021,024,027,030,032,036,038,040,042,043,044,045,046,047,049,050). No prisma import.
import { createHash } from "node:crypto";
const DAY = 86_400_000,
  HOUR = 3_600_000,
  MIN = 60_000;
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

// ================================================================= TRN003 assigned classes
export type ClassRow = {
  courseId: string;
  title: string;
  role: "LEAD" | "CO_TRAINER" | "ASSISTANT" | "GUEST" | "COVER";
  unitTitle: string;
  students: number;
  startDate: Date | null;
  endDate: Date | null;
  archived: boolean;
  published: boolean;
  ungraded: number;
  nextSessionAt: Date | null;
  coverUntil?: Date | null;
};
export function classStatus(
  c: Pick<ClassRow, "startDate" | "endDate" | "archived" | "published">,
  now: Date,
): "archived" | "draft" | "upcoming" | "running" | "finished" {
  if (c.archived) return "archived";
  if (!c.published) return "draft";
  if (c.startDate && c.startDate > now) return "upcoming";
  if (c.endDate && c.endDate < now) return "finished";
  return "running";
}
export function groupClasses(rows: ClassRow[], now: Date) {
  const withStatus = rows.map((c) => ({ ...c, status: classStatus(c, now) }));
  const order = { running: 0, upcoming: 1, draft: 2, finished: 3, archived: 4 } as const;
  const sorted = withStatus.sort(
    (a, b) => order[a.status] - order[b.status] || a.title.localeCompare(b.title),
  );
  const by = (s: string) => sorted.filter((c) => c.status === s);
  return {
    total: rows.length,
    running: by("running"),
    upcoming: by("upcoming"),
    draft: by("draft"),
    finished: by("finished"),
    archived: by("archived"),
    students: rows.filter((c) => !c.archived).reduce((s, c) => s + c.students, 0),
    ungraded: rows
      .filter((c) => !c.archived && c.role !== "GUEST")
      .reduce((s, c) => s + c.ungraded, 0),
    asLead: rows.filter((c) => c.role === "LEAD").length,
    covering: rows.filter((c) => c.role === "COVER").length,
  };
}

// ================================================================= TRN012 / TRN050 permissions
export const EXAM_TYPES_NEEDING_GRANT = ["FINAL_EXAM", "CAT", "PRACTICAL"] as const;
export const PERMISSIONS = ["exam.create", "exam.publish", "grades.override"] as const;
export function examCreationProblem(i: {
  requireGrant: boolean;
  assessmentType: string;
  role: string;
  isDraft?: boolean;
  grants: { permission: string; courseId: string | null; revokedAt: Date | null }[];
  courseId: string;
}): string | null {
  if (!i.requireGrant || i.role !== "TRAINER") return null;
  if (!(EXAM_TYPES_NEEDING_GRANT as readonly string[]).includes(i.assessmentType)) return null;
  const ok = i.grants.some(
    (g) =>
      g.permission === "exam.create" &&
      !g.revokedAt &&
      (g.courseId === null || g.courseId === i.courseId),
  );
  return ok
    ? null
    : "Creating an examination needs permission from the examination office. Ask for the 'exam.create' permission for this course.";
}
export function permissionGrantProblem(i: {
  permission: string;
  granterRole: string;
  targetRole: string;
  reason: string | null;
}): string | null {
  if (!(PERMISSIONS as readonly string[]).includes(i.permission))
    return `Unknown permission. Choose one of ${PERMISSIONS.join(", ")}.`;
  if (
    !["SUPER_ADMIN", "EXAMINATION_OFFICER", "DEPARTMENT_HEAD", "PRINCIPAL", "REGISTRAR"].includes(
      i.granterRole,
    )
  )
    return "Only the examination office or a department head can grant trainer permissions.";
  if (i.targetRole !== "TRAINER") return "Permissions are granted to trainers.";
  if (
    i.permission === "grades.override" &&
    !["SUPER_ADMIN", "PRINCIPAL", "REGISTRAR"].includes(i.granterRole)
  )
    return "Only the registry or principal can grant the grade-override permission.";
  return null;
}
export const SENSITIVE_TYPES = [
  "accommodation",
  "disciplinary",
  "support_referral",
  "finance",
  "welfare",
] as const;
export const MAX_SENSITIVE_DAYS = 30;
export function sensitiveGrantProblem(i: {
  recordType: string;
  reason: string;
  expiresAt: Date;
  now: Date;
  granterRole: string;
}): string | null {
  if (!(SENSITIVE_TYPES as readonly string[]).includes(i.recordType))
    return `Choose a record type: ${SENSITIVE_TYPES.join(", ")}.`;
  if (i.reason.trim().length < 15) return "Give a reason for the access (at least 15 characters).";
  if (
    ![
      "SUPER_ADMIN",
      "REGISTRAR",
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
      "DEPARTMENT_HEAD",
      "COUNSELLOR",
    ].includes(i.granterRole)
  )
    return "You can't grant access to sensitive records.";
  if (i.expiresAt.getTime() <= i.now.getTime()) return "The access must end in the future.";
  if (i.expiresAt.getTime() - i.now.getTime() > MAX_SENSITIVE_DAYS * DAY)
    return `Access to sensitive records can last at most ${MAX_SENSITIVE_DAYS} days; renew it if it is still needed.`;
  if (
    i.recordType === "finance" &&
    !["SUPER_ADMIN", "PRINCIPAL", "REGISTRAR"].includes(i.granterRole)
  )
    return "Only the registry or principal can open financial records to a trainer.";
  return null;
}
export function sensitiveAllowed(i: {
  recordType: string;
  studentId: string;
  now: Date;
  ownReferral?: boolean;
  grants: {
    recordType: string;
    studentId: string | null;
    expiresAt: Date;
    revokedAt: Date | null;
  }[];
}): boolean {
  if (i.ownReferral && i.recordType === "support_referral") return true; // the trainer who made the referral may see it
  return i.grants.some(
    (g) =>
      g.recordType === i.recordType &&
      !g.revokedAt &&
      g.expiresAt > i.now &&
      (g.studentId === null || g.studentId === i.studentId),
  );
}

// ================================================================= TRN015 marking-guide templates
export type TemplateItem = { text: string; guidance?: string; marks: number };
export function scaleTemplate(
  items: TemplateItem[],
  totalMarks: number,
): { items: TemplateItem[]; problem: string | null } {
  if (!items.length) return { items: [], problem: "The template has no items." };
  const sum = items.reduce((s, i) => s + (Number(i.marks) || 0), 0);
  if (sum <= 0) return { items: [], problem: "The template's marks add up to zero." };
  if (Math.abs(sum - totalMarks) < 1e-9) return { items, problem: null };
  const raw = items.map((i) => (i.marks / sum) * totalMarks);
  const floor = raw.map((x) => Math.floor(x * 2) / 2);
  let left = r2(totalMarks - floor.reduce((a, b) => a + b, 0));
  const idx = raw.map((x, i) => ({ i, frac: x - floor[i] })).sort((a, b) => b.frac - a.frac);
  for (const { i } of idx) {
    if (left <= 0) break;
    floor[i] += 0.5;
    left = r2(left - 0.5);
  }
  const scaled = items.map((it, i) => ({ ...it, marks: floor[i] }));
  const diff = r2(totalMarks - scaled.reduce((s, i) => s + i.marks, 0));
  if (diff !== 0) scaled[scaled.length - 1].marks = r2(scaled[scaled.length - 1].marks + diff);
  return {
    items: scaled,
    problem: scaled.some((i) => i.marks <= 0)
      ? "Scaling to this total leaves an item with no marks; adjust the template."
      : null,
  };
}

// ================================================================= TRN021 bulk grading
export type BulkSub = {
  id: string;
  studentUserId: string;
  score: number | null;
  isLate: boolean;
  latePenaltyPct: number | null;
  isDraft: boolean;
  gradedAt: Date | null;
  groupId: string | null;
  submitted: boolean;
};
export type BulkOpts = {
  score: number;
  totalMarks: number;
  lateMode: string;
  overwrite: boolean;
  waiveLatePenalty: boolean;
  rubric: boolean;
  competency: boolean;
};
export function bulkOptionsProblem(o: BulkOpts): string | null {
  if (o.rubric)
    return "This assignment is marked against a rubric; bulk grading sets one score, so grade rubric assignments one by one.";
  if (o.competency)
    return "Competency assignments are marked competent / not yet competent individually.";
  if (!Number.isFinite(o.score) || o.score < 0) return "Enter a score of zero or more.";
  if (o.score > o.totalMarks) return `The score can't be more than ${o.totalMarks}.`;
  return null;
}
export function bulkGradePlan(subs: BulkSub[], o: BulkOpts) {
  const rows: {
    id: string;
    studentUserId: string;
    before: number | null;
    after: number | null;
    penaltyPct: number;
    action: "grade" | "skip";
    reason?: string;
  }[] = [];
  const seenGroups = new Set<string>();
  for (const s of subs) {
    if (s.isDraft || !s.submitted) {
      rows.push({
        id: s.id,
        studentUserId: s.studentUserId,
        before: s.score,
        after: null,
        penaltyPct: 0,
        action: "skip",
        reason: "not submitted",
      });
      continue;
    }
    if (s.groupId && seenGroups.has(s.groupId)) {
      rows.push({
        id: s.id,
        studentUserId: s.studentUserId,
        before: s.score,
        after: null,
        penaltyPct: 0,
        action: "skip",
        reason: "group already covered",
      });
      continue;
    }
    if (s.gradedAt && !o.overwrite) {
      rows.push({
        id: s.id,
        studentUserId: s.studentUserId,
        before: s.score,
        after: null,
        penaltyPct: 0,
        action: "skip",
        reason: "already graded",
      });
      continue;
    }
    if (s.groupId) seenGroups.add(s.groupId);
    const pct =
      o.lateMode === "PENALTY" && s.isLate && !o.waiveLatePenalty ? (s.latePenaltyPct ?? 0) : 0;
    rows.push({
      id: s.id,
      studentUserId: s.studentUserId,
      before: s.score,
      after: r2(o.score * (1 - pct / 100)),
      penaltyPct: pct,
      action: "grade",
    });
  }
  const graded = rows.filter((r) => r.action === "grade");
  return {
    rows,
    willGrade: graded.length,
    willSkip: rows.length - graded.length,
    overwriting: graded.filter((r) => r.before !== null).length,
    lowest: graded.length ? Math.min(...graded.map((r) => r.after!)) : null,
    highest: graded.length ? Math.max(...graded.map((r) => r.after!)) : null,
  };
}
export const MAX_BULK = 300;

// ================================================================= TRN024 grade change requests
export const REQUEST_REASONS = [
  "marking_error",
  "missed_evidence",
  "moderation_outcome",
  "appeal_outcome",
  "late_penalty_waived",
  "other",
] as const;
export function gradeChangeProblem(i: {
  reasonCategory: string;
  reason: string;
  oldScore: number | null;
  newScore: number;
  totalMarks: number;
}): string | null {
  if (!(REQUEST_REASONS as readonly string[]).includes(i.reasonCategory))
    return `Choose a reason: ${REQUEST_REASONS.join(", ")}.`;
  if (i.reason.trim().length < 20) return "Explain the change in at least 20 characters.";
  if (!Number.isFinite(i.newScore) || i.newScore < 0 || i.newScore > i.totalMarks)
    return `The new score must be between 0 and ${i.totalMarks}.`;
  if (i.oldScore !== null && Math.abs(i.oldScore - i.newScore) < 1e-9)
    return "The new score is the same as the current one.";
  return null;
}
export function requestAgeing(rows: { status: string; createdAt: Date }[], now: Date) {
  const pending = rows
    .filter((r) => r.status === "pending")
    .map((r) => Math.floor((now.getTime() - r.createdAt.getTime()) / DAY));
  return {
    pending: pending.length,
    oldestDays: pending.length ? Math.max(...pending) : 0,
    overSla: pending.filter((d) => d > 5).length,
  };
}

// ================================================================= TRN027 discussion moderation
export type ModAction = { action: string; createdAt: Date };
export function postState(actions: ModAction[]): { hidden: boolean; locked: boolean } {
  let hidden = false,
    locked = false;
  for (const a of [...actions].sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime())) {
    if (a.action === "hide") hidden = true;
    if (a.action === "restore" || a.action === "unhide") hidden = false;
    if (a.action === "lock") locked = true;
    if (a.action === "unlock") locked = false;
  }
  return { hidden, locked };
}
export function moderationProblem(i: {
  action: string;
  state: { hidden: boolean; locked: boolean };
  reason: string | null;
  isRoot: boolean;
}): string | null {
  if (!["hide", "unhide", "lock", "unlock"].includes(i.action))
    return "Choose hide, unhide, lock or unlock.";
  if ((i.action === "hide" || i.action === "lock") && (i.reason ?? "").trim().length < 5)
    return "Give a short reason (at least 5 characters).";
  if (i.action === "hide" && i.state.hidden) return "That post is already hidden.";
  if (i.action === "unhide" && !i.state.hidden) return "That post is not hidden.";
  if ((i.action === "lock" || i.action === "unlock") && !i.isRoot)
    return "Lock the first post of a thread; replies follow it.";
  if (i.action === "lock" && i.state.locked) return "That thread is already locked.";
  if (i.action === "unlock" && !i.state.locked) return "That thread is not locked.";
  return null;
}
export const FLAG_REASONS = [
  "abusive",
  "off_topic",
  "spam",
  "academic_dishonesty",
  "privacy",
  "other",
] as const;
export const flagProblem = (reason: string) =>
  (FLAG_REASONS as readonly string[]).includes(reason)
    ? null
    : `Choose a reason: ${FLAG_REASONS.join(", ")}.`;
export function visibleBody(
  body: string,
  hidden: boolean,
  viewerIsStaff: boolean,
  isAuthor: boolean,
): string | null {
  return hidden && !viewerIsStaff && !isAuthor ? null : body;
}

// ================================================================= TRN030 learning-support referrals
export const REFERRAL_CATEGORIES = [
  "literacy_numeracy",
  "attendance_engagement",
  "disability_access",
  "wellbeing",
  "language",
  "study_skills",
  "other",
] as const;
export const REFERRAL_FLOW: Record<string, string[]> = {
  open: ["acknowledged", "in_progress", "closed"],
  acknowledged: ["in_progress", "closed"],
  in_progress: ["closed"],
  closed: [],
};
export function referralProblem(i: {
  category: string;
  reason: string;
  urgency: string;
  openForStudent: number;
}): string | null {
  if (!(REFERRAL_CATEGORIES as readonly string[]).includes(i.category))
    return `Choose a category: ${REFERRAL_CATEGORIES.join(", ")}.`;
  if (i.reason.trim().length < 20)
    return "Describe what you have noticed (at least 20 characters).";
  if (!["normal", "urgent"].includes(i.urgency)) return "Urgency is normal or urgent.";
  if (i.openForStudent >= 3)
    return "This learner already has three open referrals; add to one of them instead.";
  return null;
}
export function referralTransitionProblem(
  from: string,
  to: string,
  outcome: string | null,
): string | null {
  if (!(to in REFERRAL_FLOW)) return "Unknown status.";
  if (!REFERRAL_FLOW[from]?.includes(to))
    return `A ${from.replace("_", " ")} referral can't move to ${to.replace("_", " ")}.`;
  if (to === "closed" && (outcome ?? "").trim().length < 10)
    return "Record the outcome before closing (at least 10 characters).";
  return null;
}
export const referralDueHours = (urgency: string) => (urgency === "urgent" ? 24 : 120);
export function referralBreaches(
  rows: { status: string; urgency: string; createdAt: Date }[],
  now: Date,
) {
  return rows.filter(
    (r) =>
      r.status === "open" &&
      now.getTime() - r.createdAt.getTime() > referralDueHours(r.urgency) * HOUR,
  ).length;
}

// ================================================================= TRN036 workload
export const HOURS = {
  perUngradedSubmission: 0.25,
  perStudentSupport: 0.05,
  perCourseWeekPrep: 1.5,
  perLiveHour: 1,
};
export type WorkloadInput = {
  courses: {
    courseId: string;
    title: string;
    students: number;
    ungraded: number;
    weeks: number;
    liveHours: number;
  }[];
  consultationHoursBooked: number;
  referralsOpen: number;
  capacityHoursPerWeek: number;
};
export function workloadOverview(i: WorkloadInput) {
  const rows = i.courses.map((c) => {
    const marking = c.ungraded * HOURS.perUngradedSubmission;
    const support = c.students * HOURS.perStudentSupport * Math.max(1, c.weeks);
    const prep = HOURS.perCourseWeekPrep * Math.max(1, c.weeks);
    const live = c.liveHours * HOURS.perLiveHour;
    return { ...c, estimatedHours: r1(marking + support + prep + live), markingHours: r1(marking) };
  });
  const total = rows.reduce((s, r) => s + r.estimatedHours, 0) + i.consultationHoursBooked;
  const weeks = Math.max(1, ...rows.map((r) => r.weeks), 1);
  const perWeek = r1(total / weeks);
  const load = i.capacityHoursPerWeek > 0 ? perWeek / i.capacityHoursPerWeek : 0;
  return {
    courses: rows.sort((a, b) => b.estimatedHours - a.estimatedHours),
    totals: {
      courses: rows.length,
      students: rows.reduce((s, r) => s + r.students, 0),
      ungraded: rows.reduce((s, r) => s + r.ungraded, 0),
      referralsOpen: i.referralsOpen,
      estimatedHours: r1(total),
      hoursPerWeek: perWeek,
    },
    loadPercent: Math.round(load * 100),
    band: load > 1.15 ? "overloaded" : load > 0.9 ? "full" : load < 0.4 ? "light" : "balanced",
  };
}
export function workloadComparison(rows: { userId: string; loadPercent: number }[]) {
  const xs = rows.map((r) => r.loadPercent);
  const avg = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  return {
    average: Math.round(avg),
    overloaded: rows.filter((r) => r.loadPercent > 115).map((r) => r.userId),
    light: rows.filter((r) => r.loadPercent < 40).map((r) => r.userId),
    spread: xs.length ? Math.max(...xs) - Math.min(...xs) : 0,
  };
}

// ================================================================= TRN038 consultations
export const SLOT_MIN = 10,
  SLOT_MAX = 120,
  BOOK_NOTICE_HOURS = 2,
  CANCEL_NOTICE_HOURS = 4;
export const overlaps = (
  a: { startsAt: Date; endsAt: Date },
  b: { startsAt: Date; endsAt: Date },
) => a.startsAt < b.endsAt && b.startsAt < a.endsAt;
export function slotProblem(i: {
  startsAt: Date;
  endsAt: Date;
  now: Date;
  mode: string;
  location: string | null;
  existing: { startsAt: Date; endsAt: Date }[];
}): string | null {
  if (!["in_person", "online", "phone"].includes(i.mode))
    return "Mode is in_person, online or phone.";
  if (!(i.endsAt > i.startsAt)) return "The slot must end after it starts.";
  const mins = (i.endsAt.getTime() - i.startsAt.getTime()) / MIN;
  if (mins < SLOT_MIN || mins > SLOT_MAX) return `A slot lasts ${SLOT_MIN} to ${SLOT_MAX} minutes.`;
  if (i.startsAt.getTime() < i.now.getTime() + HOUR)
    return "A slot must start at least an hour from now.";
  if (i.startsAt.getTime() - i.now.getTime() > 60 * DAY)
    return "Slots can be published at most 60 days ahead.";
  if (i.mode === "in_person" && !(i.location ?? "").trim())
    return "Say where an in-person consultation happens.";
  const clash = i.existing.find((e) => overlaps(e, i));
  return clash ? "That slot overlaps another one of yours." : null;
}
export function bookingProblem(i: {
  slot: { status: string; startsAt: Date };
  now: Date;
  slotTaken: boolean;
  topic: string;
  studentBookings: { startsAt: Date; endsAt: Date }[];
  slotWindow: { startsAt: Date; endsAt: Date };
  enrolledWithTrainer: boolean;
}): string | null {
  if (!i.enrolledWithTrainer) return "You can book consultations with trainers who teach you.";
  if (i.slot.status !== "open") return "That slot is not open.";
  if (i.slotTaken) return "That slot has just been booked.";
  if (i.slot.startsAt.getTime() < i.now.getTime() + BOOK_NOTICE_HOURS * HOUR)
    return `Book at least ${BOOK_NOTICE_HOURS} hours ahead.`;
  if (i.topic.trim().length < 5) return "Tell the trainer what you want to discuss.";
  if (i.studentBookings.some((b) => overlaps(b, i.slotWindow)))
    return "You already have a consultation at that time.";
  if (i.studentBookings.length >= 3) return "You can hold at most three upcoming consultations.";
  return null;
}
export const cancelProblem = (startsAt: Date, now: Date, byStudent: boolean) =>
  byStudent && startsAt.getTime() - now.getTime() < CANCEL_NOTICE_HOURS * HOUR
    ? `Cancel at least ${CANCEL_NOTICE_HOURS} hours ahead; contact the trainer directly.`
    : null;

// ================================================================= TRN040 trainer calendar
export type CalEvent = {
  uid: string;
  kind:
    | "exam"
    | "practical"
    | "consultation"
    | "live_class"
    | "handover"
    | "assignment"
    | "study"
    | "reminder";
  title: string;
  startsAt: Date;
  endsAt: Date;
  location?: string | null;
  detail?: string | null;
};
export function mergeCalendar(groups: CalEvent[][]): {
  events: CalEvent[];
  clashes: { a: string; b: string }[];
} {
  const events = groups
    .flat()
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.uid.localeCompare(b.uid));
  const clashes: { a: string; b: string }[] = [];
  for (let i = 0; i < events.length; i++)
    for (let j = i + 1; j < events.length && events[j].startsAt < events[i].endsAt; j++)
      clashes.push({ a: events[i].uid, b: events[j].uid });
  return { events, clashes };
}
const icsDate = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
const icsEsc = (s: string) =>
  s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
export function calendarIcs(events: CalEvent[], stamp: Date, name = "Trainer calendar"): string {
  const l = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//Measur//${icsEsc(name)}//EN`,
    "CALSCALE:GREGORIAN",
  ];
  for (const e of events)
    l.push(
      "BEGIN:VEVENT",
      `UID:${e.uid}@measur`,
      `DTSTAMP:${icsDate(stamp)}`,
      `DTSTART:${icsDate(e.startsAt)}`,
      `DTEND:${icsDate(e.endsAt)}`,
      `SUMMARY:${icsEsc(`${e.title}`)}`,
      `CATEGORIES:${e.kind.toUpperCase()}`,
      ...(e.location ? [`LOCATION:${icsEsc(e.location)}`] : []),
      ...(e.detail ? [`DESCRIPTION:${icsEsc(e.detail)}`] : []),
      "END:VEVENT",
    );
  l.push("END:VCALENDAR");
  return l.join("\r\n") + "\r\n";
}

// ================================================================= TRN042 course backup
export function stable(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .sort()
    .filter((k) => o[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
    .join(",")}}`;
}
export const checksumOf = (bundle: unknown) =>
  createHash("sha256").update(stable(bundle)).digest("hex");
export const MAX_BACKUP_BYTES = 8_000_000;
export function verifyBundle(
  bundle: unknown,
  checksum: string,
): { ok: boolean; problem: string | null } {
  if (!bundle || typeof bundle !== "object") return { ok: false, problem: "The backup is empty." };
  const b = bundle as { format?: string; course?: unknown; modules?: unknown };
  if (b.format !== "measur-course-backup/1")
    return { ok: false, problem: "Unrecognised backup format." };
  if (!b.course || !Array.isArray(b.modules))
    return { ok: false, problem: "The backup has no course or modules." };
  return checksumOf(bundle) === checksum
    ? { ok: true, problem: null }
    : {
        ok: false,
        problem: "The backup's checksum does not match: it has been altered or damaged.",
      };
}
export function bundleSummary(b: {
  modules: { lessons: unknown[] }[];
  assignments?: unknown[];
  assessments?: unknown[];
}) {
  return {
    modules: b.modules.length,
    lessons: b.modules.reduce((s, m) => s + m.lessons.length, 0),
    assignments: b.assignments?.length ?? 0,
    assessments: b.assessments?.length ?? 0,
  };
}

// ================================================================= TRN043 evaluation review
export function evaluationReview(
  rows: { type: string; rating: number; comment: string | null; createdAt: Date }[],
  minResponses: number,
) {
  const part = (t: string) => {
    const rs = rows.filter((r) => r.type === t);
    const n = rs.length;
    if (n < minResponses)
      return {
        n,
        average: null as number | null,
        enough: false,
        distribution: null as number[] | null,
      };
    const dist = [1, 2, 3, 4, 5].map((s) => rs.filter((r) => r.rating === s).length);
    return {
      n,
      average: r2(rs.reduce((s, r) => s + r.rating, 0) / n),
      enough: true,
      distribution: dist,
    };
  };
  const course = part("course"),
    trainer = part("trainer");
  const comments = rows.filter((r) => r.comment && r.comment.trim()).length;
  const flags: string[] = [];
  if (course.enough && course.average! < 3) flags.push("low_course_rating");
  if (trainer.enough && trainer.average! < 3) flags.push("low_trainer_rating");
  if (course.enough && course.distribution![0] + course.distribution![1] > course.n * 0.3)
    flags.push("many_low_scores");
  if (!course.enough) flags.push("too_few_responses_to_report");
  return { course, trainer, comments, flags };
}
export function evaluationTrend(
  rows: { rating: number; type: string; createdAt: Date }[],
  minPerMonth = 3,
) {
  const by = new Map<string, number[]>();
  for (const r of rows.filter((x) => x.type === "course")) {
    const k = r.createdAt.toISOString().slice(0, 7);
    by.set(k, [...(by.get(k) ?? []), r.rating]);
  }
  const months = [...by]
    .sort(([a], [b]) => a.localeCompare(b))
    .filter(([, v]) => v.length >= minPerMonth)
    .map(([month, v]) => ({
      month,
      n: v.length,
      average: r2(v.reduce((a, b) => a + b, 0) / v.length),
    }));
  const direction =
    months.length < 2
      ? "unknown"
      : months[months.length - 1].average - months[0].average > 0.3
        ? "improving"
        : months[0].average - months[months.length - 1].average > 0.3
          ? "declining"
          : "steady";
  return { months, direction };
}
export const replyProblem = (body: string) =>
  body.trim().length < 20
    ? "Write a response of at least 20 characters."
    : body.length > 3000
      ? "A response can be at most 3000 characters."
      : null;

// ================================================================= TRN044 reflection
export const REFLECTION_PROMPTS = [
  "What worked well this week, and why?",
  "What would I change if I taught this again?",
  "Which learners did I not reach, and what could help?",
  "What did I learn about my own practice?",
];
export function reflectionProblem(i: {
  body: string;
  tags: string[];
  mood?: number | null;
}): string | null {
  if (i.body.trim().length < 30)
    return "Write at least 30 characters so the entry is useful when you read it back.";
  if (i.body.length > 8000) return "An entry can be at most 8000 characters.";
  if (i.tags.length > 8 || i.tags.some((t) => !/^[a-z0-9 _-]{2,30}$/i.test(t)))
    return "Use up to 8 short tags (letters, numbers, spaces, - or _).";
  if (
    i.mood !== undefined &&
    i.mood !== null &&
    (!Number.isInteger(i.mood) || i.mood < 1 || i.mood > 5)
  )
    return "Mood is a whole number from 1 to 5.";
  return null;
}
export function reflectionSummary(
  rows: { tags: string[]; mood: number | null; createdAt: Date }[],
  now: Date,
) {
  const tags = new Map<string, number>();
  for (const r of rows)
    for (const t of r.tags) tags.set(t.toLowerCase(), (tags.get(t.toLowerCase()) ?? 0) + 1);
  const moods = rows.filter((r) => r.mood !== null).map((r) => r.mood!);
  const recent = rows.filter((r) => now.getTime() - r.createdAt.getTime() < 30 * DAY).length;
  return {
    entries: rows.length,
    last30Days: recent,
    averageMood: moods.length ? r1(moods.reduce((a, b) => a + b, 0) / moods.length) : null,
    topTags: [...tags]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag, count]) => ({ tag, count })),
    nudge: recent === 0 ? "You haven't written a reflection in the last 30 days." : null,
  };
}

// ================================================================= TRN045 co-trainer collaboration, TRN046 handover
export type CoRole = "LEAD" | "CO_TRAINER" | "ASSISTANT" | "GUEST" | "COVER";
export const CO_ACTIONS = [
  "grade",
  "edit_content",
  "mark_attendance",
  "post_announcement",
  "manage_roster",
  "view",
  "collaborate",
] as const;
const PERM: Record<CoRole, string[]> = {
  LEAD: [...CO_ACTIONS],
  COVER: ["grade", "edit_content", "mark_attendance", "post_announcement", "view", "collaborate"],
  CO_TRAINER: [
    "grade",
    "edit_content",
    "mark_attendance",
    "post_announcement",
    "view",
    "collaborate",
  ],
  ASSISTANT: ["mark_attendance", "view", "collaborate"],
  GUEST: ["view"],
};
export const coTrainerCan = (role: string, action: string) =>
  (PERM[role as CoRole] ?? []).includes(action);
export function collabItemProblem(i: {
  kind: string;
  body: string;
  assignedToUserId?: string | null;
  dueAt?: Date | null;
  now: Date;
  authorRole: CoRole;
  assigneeOnCourse: boolean;
}): string | null {
  if (!["note", "task"].includes(i.kind)) return "Choose note or task.";
  if (i.body.trim().length < 3 || i.body.length > 2000) return "Write 3 to 2000 characters.";
  if (!coTrainerCan(i.authorRole, "collaborate"))
    return "Your role on this course can read but not add to the shared board.";
  if (i.kind === "note" && (i.assignedToUserId || i.dueAt))
    return "A note can't be assigned or have a due date; make it a task.";
  if (i.kind === "task" && i.assignedToUserId && !i.assigneeOnCourse)
    return "Assign tasks to a trainer on this course.";
  if (i.dueAt && i.dueAt.getTime() < i.now.getTime() - MIN)
    return "The due date can't be in the past.";
  return null;
}
export const MAX_HANDOVER_DAYS = 60;
export function handoverProblem(i: {
  fromUserId: string;
  toUserId: string;
  startsAt: Date;
  endsAt: Date;
  note: string;
  now: Date;
  coverIsTrainer: boolean;
  overlapping: boolean;
  fromIsLead: boolean;
}): string | null {
  if (!i.fromIsLead) return "Only the lead trainer (or an administrator) can hand a course over.";
  if (i.fromUserId === i.toUserId) return "Choose a different trainer to cover.";
  if (!i.coverIsTrainer) return "The cover must be an active trainer.";
  if (!(i.endsAt > i.startsAt)) return "The cover must end after it starts.";
  if (i.endsAt.getTime() <= i.now.getTime()) return "The cover must end in the future.";
  if (i.endsAt.getTime() - i.startsAt.getTime() > MAX_HANDOVER_DAYS * DAY)
    return `Cover can last at most ${MAX_HANDOVER_DAYS} days.`;
  if (i.note.trim().length < 40)
    return "Write a handover note of at least 40 characters: where the class is up to, what is due, who needs attention.";
  if (i.overlapping) return "That trainer already covers this course in that period.";
  return null;
}
export type Handover = { status: string; startsAt: Date; endsAt: Date };
export const handoverActive = (h: Handover, now: Date) =>
  h.status === "scheduled" && h.startsAt <= now && now < h.endsAt;
export const handoverShouldEnd = (h: Handover, now: Date) =>
  h.status === "scheduled" && h.endsAt <= now;

// ================================================================= TRN047 resource sharing
export const VISIBILITY = ["private", "department", "all_trainers"] as const;
export function resourceProblem(i: {
  title: string;
  kind: string;
  url?: string | null;
  body?: string | null;
  visibility: string;
  tags: string[];
}): string | null {
  if (i.title.trim().length < 3 || i.title.length > 120)
    return "Give the resource a title of 3 to 120 characters.";
  if (!["link", "document", "lesson_plan", "activity", "template", "other"].includes(i.kind))
    return "Unknown resource kind.";
  if (!(VISIBILITY as readonly string[]).includes(i.visibility))
    return `Visibility is ${VISIBILITY.join(", ")}.`;
  if (!i.url && !(i.body ?? "").trim()) return "Add a link or some content.";
  if (i.url && !/^https?:\/\//i.test(i.url)) return "A link must start with http:// or https://.";
  if (i.body && i.body.length > 20000) return "Content can be at most 20000 characters.";
  if (i.tags.length > 8) return "At most 8 tags.";
  return null;
}
export function canViewResource(
  r: { ownerUserId: string; visibility: string; archivedAt: Date | null },
  viewer: { id: string; role: string; sameDepartmentAsOwner: boolean },
): boolean {
  if (r.archivedAt) return r.ownerUserId === viewer.id;
  if (r.ownerUserId === viewer.id || ["SUPER_ADMIN", "QA_OFFICER"].includes(viewer.role))
    return true;
  if (
    viewer.role !== "TRAINER" &&
    !["DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"].includes(viewer.role)
  )
    return false;
  return (
    r.visibility === "all_trainers" ||
    (r.visibility === "department" && viewer.sameDepartmentAsOwner)
  );
}
export const copyProblem = (
  r: { ownerUserId: string; visibility: string },
  userId: string,
  mayView: boolean,
) =>
  !mayView
    ? "You can't see that resource."
    : r.ownerUserId === userId
      ? "That resource is already yours."
      : null;

// ================================================================= TRN049 trainer activity history
export function categoriseAction(action: string): string {
  const a = action.toUpperCase();
  if (/ATTENDANCE/.test(a)) return "attendance";
  if (/GRADE|MARK|OVERRIDE/.test(a)) return "grading";
  if (/EXAM|QUIZ|ASSESSMENT|QUESTION/.test(a)) return "assessment";
  if (/COURSE|LESSON|CONTENT|MODULE|CURRICULUM/.test(a)) return "content";
  if (/ATTENDANCE/.test(a)) return "attendance";
  if (/LOGIN|SESSION|MFA|PASSWORD/.test(a)) return "access";
  if (/REFERRAL|CONSULT|SUPPORT/.test(a)) return "support";
  return "other";
}
export function summariseActivity(rows: { action: string; createdAt: Date }[]) {
  const cats = new Map<string, number>();
  const days = new Set<string>();
  const actions = new Map<string, number>();
  for (const r of rows) {
    const c = categoriseAction(r.action);
    cats.set(c, (cats.get(c) ?? 0) + 1);
    days.add(r.createdAt.toISOString().slice(0, 10));
    actions.set(r.action, (actions.get(r.action) ?? 0) + 1);
  }
  return {
    events: rows.length,
    activeDays: days.size,
    byCategory: [...cats]
      .sort((a, b) => b[1] - a[1])
      .map(([category, count]) => ({ category, count })),
    topActions: [...actions]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([action, count]) => ({ action, count })),
  };
}
export function historyAccessProblem(i: {
  viewerId: string;
  viewerRole: string;
  targetUserId: string;
}): string | null {
  if (i.viewerId === i.targetUserId) return null;
  return [
    "SUPER_ADMIN",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "DEPARTMENT_HEAD",
    "QA_OFFICER",
    "AUDITOR",
    "HR_OFFICER",
  ].includes(i.viewerRole)
    ? null
    : "You can see only your own activity history.";
}
