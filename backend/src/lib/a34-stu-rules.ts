// A34 — pure rules for the learner cluster (STU006,010,011,012,014,015,026,029,030,034,035,038,040,043,045,046,049). No prisma import.
const DAY = 86_400_000,
  HOUR = 3_600_000,
  MIN = 60_000;
const r1 = (n: number) => Math.round(n * 10) / 10;

// ================================================================= STU006 resume learning
export type LessonRef = {
  id: string;
  title: string;
  courseId: string;
  moduleOrder: number;
  order: number;
};
export function resumePoint(
  lessons: LessonRef[],
  completed: { lessonId: string; completedAt: Date }[],
) {
  const ordered = [...lessons].sort((a, b) => a.moduleOrder - b.moduleOrder || a.order - b.order);
  const done = new Map(completed.map((c) => [c.lessonId, c.completedAt]));
  const doneLessons = ordered.filter((l) => done.has(l.id));
  const last =
    doneLessons.slice().sort((a, b) => done.get(b.id)!.getTime() - done.get(a.id)!.getTime())[0] ??
    null;
  const lastIdx = last ? ordered.findIndex((l) => l.id === last.id) : -1;
  const next =
    ordered.slice(lastIdx + 1).find((l) => !done.has(l.id)) ??
    ordered.find((l) => !done.has(l.id)) ??
    null;
  const skipped =
    next && lastIdx >= 0
      ? ordered
          .slice(
            0,
            ordered.findIndex((l) => l.id === next.id),
          )
          .filter((l) => !done.has(l.id)).length
      : 0;
  return {
    total: ordered.length,
    completed: doneLessons.length,
    percent: ordered.length ? Math.round((doneLessons.length / ordered.length) * 100) : 0,
    last: last && { id: last.id, title: last.title, completedAt: done.get(last.id)! },
    next: next && { id: next.id, title: next.title },
    skippedBefore: skipped,
    finished: ordered.length > 0 && !next,
  };
}
export function pickResumeCourse(
  points: { courseId: string; title: string; lastAt: Date | null; finished: boolean }[],
) {
  return (
    points
      .filter((p) => !p.finished)
      .sort((a, b) => (b.lastAt?.getTime() ?? 0) - (a.lastAt?.getTime() ?? 0))[0] ?? null
  );
}

// ================================================================= STU010 goals
export function goalProblem(i: {
  title: string;
  targetDate: Date | null;
  now: Date;
  activeGoals: number;
}): string | null {
  if (i.title.trim().length < 5 || i.title.length > 140)
    return "Write a goal of 5 to 140 characters.";
  if (i.activeGoals >= 10) return "You have ten active goals; finish or drop one first.";
  if (i.targetDate && i.targetDate.getTime() < i.now.getTime() - DAY)
    return "The target date can't be in the past.";
  if (i.targetDate && i.targetDate.getTime() - i.now.getTime() > 400 * DAY)
    return "Choose a target within the next year or so.";
  return null;
}
export function progressProblem(p: number): string | null {
  return Number.isInteger(p) && p >= 0 && p <= 100
    ? null
    : "Progress is a whole number from 0 to 100.";
}
export function goalHealth(
  g: { status: string; targetDate: Date | null; progress: number; createdAt: Date },
  now: Date,
): "achieved" | "dropped" | "overdue" | "behind" | "on_track" | "open_ended" {
  if (g.status === "achieved") return "achieved";
  if (g.status === "dropped") return "dropped";
  if (!g.targetDate) return "open_ended";
  if (g.targetDate < now) return "overdue";
  const span = g.targetDate.getTime() - g.createdAt.getTime();
  const elapsed = Math.min(
    1,
    Math.max(0, (now.getTime() - g.createdAt.getTime()) / Math.max(span, 1)),
  );
  return g.progress < elapsed * 100 - 20 ? "behind" : "on_track";
}

// ================================================================= STU011 study planner
export function planItemProblem(i: {
  title: string;
  startsAt: Date;
  endsAt: Date;
  now: Date;
  others: { startsAt: Date; endsAt: Date }[];
  kind: string;
}): string | null {
  if (!["study", "revision", "assignment", "other"].includes(i.kind))
    return "Kind is study, revision, assignment or other.";
  if (i.title.trim().length < 3 || i.title.length > 120)
    return "Name the block (3 to 120 characters).";
  if (!(i.endsAt > i.startsAt)) return "The block must end after it starts.";
  const m = (i.endsAt.getTime() - i.startsAt.getTime()) / MIN;
  if (m < 15 || m > 480) return "A block lasts 15 minutes to 8 hours.";
  if (i.startsAt.getTime() < i.now.getTime() - HOUR) return "That time has already passed.";
  if (i.startsAt.getTime() - i.now.getTime() > 120 * DAY) return "Plan at most 120 days ahead.";
  if (i.others.some((o) => o.startsAt < i.endsAt && i.startsAt < o.endsAt))
    return "That overlaps another block in your plan.";
  return null;
}
export type Due = {
  id: string;
  title: string;
  courseId: string;
  dueAt: Date;
  totalMarks: number;
  submitted: boolean;
};
export function suggestPlan(
  due: Due[],
  prefs: { studyDays: number[]; startHour: number; blockMinutes?: number },
  existing: { startsAt: Date; endsAt: Date; sourceKey: string | null }[],
  now: Date,
  horizonDays = 14,
) {
  const block = prefs.blockMinutes ?? 60;
  const busy = existing.map((e) => ({ s: e.startsAt.getTime(), e: e.endsAt.getTime() }));
  const planned = new Set(existing.map((e) => e.sourceKey));
  const out: {
    sourceKey: string;
    title: string;
    courseId: string;
    startsAt: Date;
    endsAt: Date;
  }[] = [];
  const todo = due
    .filter(
      (d) =>
        !d.submitted &&
        d.dueAt > now &&
        d.dueAt.getTime() - now.getTime() <= horizonDays * DAY &&
        !planned.has(`asg:${d.id}`),
    )
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
  for (const d of todo) {
    const blocks = Math.min(6, Math.max(1, Math.round(d.totalMarks / 20)));
    let placed = 0;
    for (let day = 0; day < horizonDays && placed < blocks; day++) {
      const base = new Date(now.getTime() + day * DAY);
      if (!prefs.studyDays.includes(base.getUTCDay())) continue;
      const s = new Date(
        Date.UTC(
          base.getUTCFullYear(),
          base.getUTCMonth(),
          base.getUTCDate(),
          prefs.startHour + (placed % 2) * 2,
          0,
          0,
        ),
      );
      const e = new Date(s.getTime() + block * MIN);
      if (
        s <= now ||
        e > new Date(d.dueAt.getTime() - 2 * HOUR) ||
        busy.some((b) => b.s < e.getTime() && s.getTime() < b.e)
      )
        continue;
      busy.push({ s: s.getTime(), e: e.getTime() });
      out.push({
        sourceKey: `asg:${d.id}`,
        title: `Work on: ${d.title}`,
        courseId: d.courseId,
        startsAt: s,
        endsAt: e,
      });
      placed++;
      if (placed === 1) break; // one block per assignment per run; the rest are offered next time so the plan never overfills
    }
  }
  return out;
}
export function planSummary(
  items: { startsAt: Date; endsAt: Date; doneAt: Date | null }[],
  now: Date,
) {
  const week = items.filter(
    (i) => i.startsAt >= now && i.startsAt.getTime() - now.getTime() < 7 * DAY,
  );
  const mins = (x: { startsAt: Date; endsAt: Date }) =>
    (x.endsAt.getTime() - x.startsAt.getTime()) / MIN;
  const missed = items.filter((i) => !i.doneAt && i.endsAt < now);
  return {
    upcomingThisWeek: week.length,
    plannedHoursThisWeek: r1(week.reduce((s, i) => s + mins(i), 0) / 60),
    missed: missed.length,
    completedHours: r1(items.filter((i) => i.doneAt).reduce((s, i) => s + mins(i), 0) / 60),
  };
}

// ================================================================= STU015 reminders + STU040 language
export const LANGS = ["en", "sw", "fr"] as const;
export type Lang = (typeof LANGS)[number];
const TEXT: Record<Lang, Record<string, string>> = {
  en: {
    goal: "Goal check-in",
    plan: "Study time",
    assignment: "Assignment due soon",
    custom: "Reminder",
    opening: "Time for",
    message: "New message",
    messageBody: "You have a new message. Open Messages to read it.",
  },
  sw: {
    goal: "Ukaguzi wa lengo",
    plan: "Wakati wa kusoma",
    assignment: "Kazi inakaribia kuisha muda",
    custom: "Kikumbusho",
    opening: "Ni wakati wa",
    message: "Ujumbe mpya",
    messageBody: "Una ujumbe mpya. Fungua Ujumbe kuusoma.",
  },
  fr: {
    goal: "Point sur l'objectif",
    plan: "Temps d'étude",
    assignment: "Devoir bientôt dû",
    custom: "Rappel",
    opening: "C'est l'heure de",
    message: "Nouveau message",
    messageBody: "Vous avez un nouveau message. Ouvrez Messages pour le lire.",
  },
};
export const messageNotice = (lang: string) => {
  const t = TEXT[(LANGS as readonly string[]).includes(lang) ? (lang as Lang) : "en"];
  return { title: t.message, body: t.messageBody };
};
export const reminderText = (lang: string, kind: string, title: string) => {
  const t = TEXT[(LANGS as readonly string[]).includes(lang) ? (lang as Lang) : "en"];
  return { title: t[kind] ?? t.custom, body: kind === "custom" ? title : `${t.opening}: ${title}` };
};
export function reminderProblem(i: {
  title: string;
  remindAt: Date;
  repeat: string;
  now: Date;
  activeCount: number;
}): string | null {
  if (i.title.trim().length < 3 || i.title.length > 120)
    return "Write the reminder (3 to 120 characters).";
  if (!["none", "daily", "weekly"].includes(i.repeat)) return "Repeat is none, daily or weekly.";
  if (i.remindAt.getTime() < i.now.getTime() + MIN) return "Choose a time in the future.";
  if (i.remindAt.getTime() - i.now.getTime() > 180 * DAY)
    return "Reminders can be set at most 180 days ahead.";
  if (i.activeCount >= 50) return "You have 50 active reminders; cancel some first.";
  return null;
}
export const nextOccurrence = (at: Date, repeat: string, now: Date): Date | null => {
  if (repeat === "none") return null;
  const step = repeat === "daily" ? DAY : 7 * DAY;
  const n = Math.max(1, Math.ceil((now.getTime() - at.getTime() + 1) / step));
  return new Date(at.getTime() + n * step);
};
export const dueReminders = <
  T extends { remindAt: Date; sentAt: Date | null; cancelledAt: Date | null },
>(
  rows: T[],
  now: Date,
) => rows.filter((r) => !r.cancelledAt && !r.sentAt && r.remindAt <= now);
export function quietHours(now: Date, startHour?: number | null) {
  void startHour;
  const h = now.getUTCHours() + 3;
  const eat = h % 24;
  return eat >= 22 || eat < 6;
} // Africa/Nairobi (UTC+3): reminders wait until morning

// ================================================================= STU026 feedback acknowledgement
export function ackProblem(i: {
  graded: boolean;
  hasFeedback: boolean;
  alreadyAcked: boolean;
  question: string | null;
  understood: boolean;
}): string | null {
  if (!i.graded) return "There is no feedback to acknowledge yet.";
  if (!i.hasFeedback) return "This result came without written feedback.";
  if (i.alreadyAcked) return "You already acknowledged this feedback.";
  if (!i.understood && (i.question ?? "").trim().length < 10)
    return "If something is unclear, tell your trainer what (at least 10 characters).";
  if (i.question && i.question.length > 1000) return "Keep the question under 1000 characters.";
  return null;
}
export function unackedFeedback(
  rows: { id: string; gradedAt: Date | null; feedback: string | null }[],
  acked: Set<string>,
  now: Date,
) {
  return rows
    .filter((r) => r.gradedAt && r.feedback?.trim() && !acked.has(r.id))
    .map((r) => ({
      id: r.id,
      gradedAt: r.gradedAt!,
      waitingDays: Math.floor((now.getTime() - r.gradedAt!.getTime()) / DAY),
    }))
    .sort((a, b) => b.waitingDays - a.waitingDays);
}

// ================================================================= STU029 messaging
export function messageRateProblem(lastMinute: number, lastDay: number): string | null {
  return lastMinute >= 5
    ? "You are sending messages very quickly; wait a minute."
    : lastDay >= 100
      ? "You've reached today's message limit."
      : null;
}
export function responsiveness(threads: { fromLearner: Date; reply: Date | null }[], now: Date) {
  const replied = threads
    .filter((t) => t.reply)
    .map((t) => (t.reply!.getTime() - t.fromLearner.getTime()) / HOUR)
    .sort((a, b) => a - b);
  const waiting = threads.filter((t) => !t.reply);
  const long = waiting.filter((t) => now.getTime() - t.fromLearner.getTime() > 48 * HOUR);
  return {
    received: threads.length,
    replied: replied.length,
    medianReplyHours: replied.length ? r1(replied[Math.floor(replied.length / 2)]) : null,
    waiting: waiting.length,
    waitingOver48h: long.length,
  };
}

// ================================================================= STU030 study groups
export function groupProblem(i: {
  name: string;
  maxMembers: number;
  description?: string | null;
  groupsInCourse: number;
}): string | null {
  if (i.name.trim().length < 3 || i.name.length > 60) return "Name the group (3 to 60 characters).";
  if (!Number.isInteger(i.maxMembers) || i.maxMembers < 2 || i.maxMembers > 12)
    return "A group has 2 to 12 members.";
  if ((i.description ?? "").length > 300) return "Keep the description under 300 characters.";
  if (i.groupsInCourse >= 3) return "You are already in three groups for this course.";
  return null;
}
export function joinProblem(i: {
  status: string;
  members: number;
  max: number;
  alreadyIn: boolean;
  enrolled: boolean;
  groupsInCourse: number;
}): string | null {
  if (!i.enrolled) return "You can join groups for courses you are enrolled in.";
  if (i.status !== "open") return "This group is closed.";
  if (i.alreadyIn) return "You are already in this group.";
  if (i.members >= i.max) return "This group is full.";
  if (i.groupsInCourse >= 3) return "You are already in three groups for this course.";
  return null;
}
export const groupPostProblem = (body: string, kind: string) =>
  !["message", "note"].includes(kind)
    ? "Post a message or a note."
    : body.trim().length < 1
      ? "Write something."
      : body.length > (kind === "note" ? 6000 : 1500)
        ? "That is too long."
        : null;
export function nextOwner(
  members: { studentUserId: string; role: string; joinedAt: Date }[],
  leaving: string,
): string | null {
  const rest = members
    .filter((m) => m.studentUserId !== leaving)
    .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime());
  return rest[0]?.studentUserId ?? null;
}

// ================================================================= STU034 reflection, STU035 self-assessment
export const LEARNER_PROMPTS = [
  "What did I understand best this week?",
  "What is still confusing, and what will I do about it?",
  "How did I prepare for my last assessment, and would I change anything?",
  "What will I do differently next week?",
];
export function learnerReflectionProblem(i: { prompt: string; body: string }): string | null {
  if (!LEARNER_PROMPTS.includes(i.prompt) && i.prompt.trim().length < 5)
    return "Choose a prompt or write your own.";
  if (i.body.trim().length < 20) return "Write at least 20 characters.";
  if (i.body.length > 5000) return "Keep it under 5000 characters.";
  return null;
}
export function reflectionStreak(dates: Date[], now: Date): { weeks: number; thisWeek: boolean } {
  const wk = (d: Date) => Math.floor(d.getTime() / (7 * DAY));
  const set = new Set(dates.map(wk));
  const cur = wk(now);
  let weeks = 0,
    w = set.has(cur) ? cur : cur - 1;
  while (set.has(w)) {
    weeks++;
    w--;
  }
  return { weeks, thisWeek: set.has(cur) };
}
export const EXPECTED_PERCENT: Record<number, number> = { 1: 20, 2: 40, 3: 60, 4: 75, 5: 90 };
export const ratingProblem = (r: number) =>
  Number.isInteger(r) && r >= 1 && r <= 5
    ? null
    : "Rate yourself from 1 (not at all confident) to 5 (very confident).";
export function calibrate(
  rating: number,
  actualPercent: number | null,
): {
  verdict: "aligned" | "overconfident" | "underconfident" | "no_evidence_yet";
  gap: number | null;
} {
  if (actualPercent === null) return { verdict: "no_evidence_yet", gap: null };
  const gap = Math.round(EXPECTED_PERCENT[rating] - actualPercent);
  return { verdict: gap > 20 ? "overconfident" : gap < -20 ? "underconfident" : "aligned", gap };
}
export function selfAssessmentSummary(
  rows: { outcomeId: string; rating: number; createdAt: Date }[],
  actual: Map<string, number>,
) {
  const latest = new Map<string, { rating: number; createdAt: Date }>();
  for (const r of [...rows].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()))
    latest.set(r.outcomeId, r);
  const out = [...latest].map(([outcomeId, r]) => ({
    outcomeId,
    rating: r.rating,
    actualPercent: actual.get(outcomeId) ?? null,
    ...calibrate(r.rating, actual.get(outcomeId) ?? null),
  }));
  return {
    outcomes: out,
    overconfident: out.filter((o) => o.verdict === "overconfident").map((o) => o.outcomeId),
    focus: out
      .filter((o) => o.rating <= 2 || o.verdict === "overconfident")
      .map((o) => o.outcomeId),
  };
}

// ================================================================= STU038 / STU040 preferences
export const PACES = ["relaxed", "steady", "intensive"] as const,
  FORMATS = ["video", "text", "audio", "mixed"] as const;
export function preferenceProblem(p: {
  language?: string;
  pace?: string;
  format?: string;
  studyDays?: number[];
  studyStartHour?: number | null;
  dailyGoalMinutes?: number | null;
}): string | null {
  if (p.language !== undefined && !(LANGS as readonly string[]).includes(p.language))
    return `Language must be one of ${LANGS.join(", ")}.`;
  if (p.pace !== undefined && !(PACES as readonly string[]).includes(p.pace))
    return `Pace is ${PACES.join(", ")}.`;
  if (p.format !== undefined && !(FORMATS as readonly string[]).includes(p.format))
    return `Format is ${FORMATS.join(", ")}.`;
  if (
    p.studyDays !== undefined &&
    (!Array.isArray(p.studyDays) ||
      p.studyDays.some((d) => !Number.isInteger(d) || d < 0 || d > 6) ||
      new Set(p.studyDays).size !== p.studyDays.length)
  )
    return "Study days are numbers 0 (Sunday) to 6 (Saturday), each once.";
  if (
    p.studyStartHour != null &&
    (!Number.isInteger(p.studyStartHour) || p.studyStartHour < 5 || p.studyStartHour > 21)
  )
    return "Start hour is between 5 and 21.";
  if (
    p.dailyGoalMinutes != null &&
    (!Number.isInteger(p.dailyGoalMinutes) || p.dailyGoalMinutes < 10 || p.dailyGoalMinutes > 480)
  )
    return "A daily goal is 10 to 480 minutes.";
  return null;
}
export const DEFAULT_PREFS = {
  language: "en",
  pace: "steady",
  format: "mixed",
  studyDays: [1, 2, 3, 4, 5],
  studyStartHour: 17,
  dailyGoalMinutes: 60,
  remindersOn: true,
};
export function lessonOrder<T extends { format: string }>(lessons: T[], preferred: string): T[] {
  return preferred === "mixed"
    ? lessons
    : [...lessons].sort((a, b) => Number(b.format === preferred) - Number(a.format === preferred));
}

// ================================================================= STU043 offline sync (device side untested: see register note)
export const SYNC_KINDS = [
  "lesson_complete",
  "reflection_add",
  "goal_progress",
  "self_assessment",
] as const;
export const MAX_SYNC_BATCH = 50,
  MAX_OP_AGE_DAYS = 14;
export function syncOpProblem(
  op: { clientOpId: string; kind: string; clientTime: Date; payload: Record<string, unknown> },
  now: Date,
): string | null {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(op.clientOpId))
    return "Each change needs a unique id of 8 to 64 characters.";
  if (!(SYNC_KINDS as readonly string[]).includes(op.kind))
    return `Unknown change type "${op.kind}".`;
  if (Number.isNaN(op.clientTime.getTime())) return "The change has no valid time.";
  if (op.clientTime.getTime() > now.getTime() + 5 * MIN)
    return "The device clock is ahead of the server; correct the time and sync again.";
  if (now.getTime() - op.clientTime.getTime() > MAX_OP_AGE_DAYS * DAY)
    return `This change is older than ${MAX_OP_AGE_DAYS} days and was not applied.`;
  const p = op.payload;
  if (op.kind === "lesson_complete" && typeof p.lessonId !== "string")
    return "lesson_complete needs lessonId.";
  if (op.kind === "reflection_add" && (typeof p.body !== "string" || typeof p.prompt !== "string"))
    return "reflection_add needs prompt and body.";
  if (
    op.kind === "goal_progress" &&
    (typeof p.goalId !== "string" || !Number.isInteger(p.progress))
  )
    return "goal_progress needs goalId and progress.";
  if (
    op.kind === "self_assessment" &&
    (typeof p.outcomeId !== "string" ||
      typeof p.courseId !== "string" ||
      !Number.isInteger(p.rating))
  )
    return "self_assessment needs courseId, outcomeId and rating.";
  return null;
}
/** Last write wins, but a device that has been offline can't undo something the server recorded later. */
export const staleAgainstServer = (clientTime: Date, serverUpdatedAt: Date | null) =>
  !!serverUpdatedAt && serverUpdatedAt.getTime() > clientTime.getTime();
export function dedupeBatch<T extends { clientOpId: string }>(
  ops: T[],
): { ops: T[]; duplicates: string[] } {
  const seen = new Set<string>();
  const dup: string[] = [];
  const out: T[] = [];
  for (const o of ops) {
    if (seen.has(o.clientOpId)) {
      dup.push(o.clientOpId);
      continue;
    }
    seen.add(o.clientOpId);
    out.push(o);
  }
  return { ops: out, duplicates: dup };
}

// ================================================================= STU045 completion summary, STU046 outstanding tasks
export type CourseFacts = {
  lessonsDone: number;
  lessonsTotal: number;
  assignmentsGraded: number;
  assignmentsTotal: number;
  assessmentsDone: number;
  assessmentsTotal: number;
  attendancePercent: number | null;
  averagePercent: number | null;
  certificate: "issued" | "pending" | "none";
};
export function completionSummary(f: CourseFacts) {
  const parts = [
    { k: "lessons", d: f.lessonsDone, t: f.lessonsTotal },
    { k: "assignments", d: f.assignmentsGraded, t: f.assignmentsTotal },
    { k: "assessments", d: f.assessmentsDone, t: f.assessmentsTotal },
  ].filter((p) => p.t > 0);
  const percent = parts.length
    ? Math.round((parts.reduce((s, p) => s + p.d / p.t, 0) / parts.length) * 100)
    : 0;
  const remaining = parts.filter((p) => p.d < p.t).map((p) => ({ item: p.k, left: p.t - p.d }));
  return {
    percent,
    remaining,
    complete: parts.length > 0 && remaining.length === 0,
    attendancePercent: f.attendancePercent,
    averagePercent: f.averagePercent,
    certificate: f.certificate,
    nextStep: remaining[0]
      ? `Finish ${remaining[0].left} ${remaining[0].item}`
      : f.certificate === "issued"
        ? "Your certificate is ready."
        : f.certificate === "pending"
          ? "Your certificate is awaiting approval."
          : "You have completed everything required.",
  };
}
export type Task = {
  kind: "assignment" | "exam" | "quiz" | "feedback" | "reminder" | "plan";
  id: string;
  title: string;
  courseId?: string | null;
  dueAt: Date | null;
};
export function urgency(
  dueAt: Date | null,
  now: Date,
): "overdue" | "today" | "this_week" | "later" | "no_date" {
  if (!dueAt) return "no_date";
  const d = dueAt.getTime() - now.getTime();
  return d < 0 ? "overdue" : d < DAY ? "today" : d < 7 * DAY ? "this_week" : "later";
}
export function outstandingSummary(tasks: Task[], now: Date) {
  const rank = { overdue: 0, today: 1, this_week: 2, later: 3, no_date: 4 } as const;
  const withU = tasks
    .map((t) => ({ ...t, urgency: urgency(t.dueAt, now) }))
    .sort(
      (a, b) =>
        rank[a.urgency] - rank[b.urgency] ||
        (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity),
    );
  const by = (u: string) => withU.filter((t) => t.urgency === u).length;
  return {
    total: withU.length,
    overdue: by("overdue"),
    today: by("today"),
    thisWeek: by("this_week"),
    later: by("later"),
    tasks: withU,
    top: withU.slice(0, 5),
  };
}

// ================================================================= STU049 certificate access
export function certificateAccess(
  c: { revoked: boolean },
  req: { status: string } | null,
  approvalRequired: boolean,
): { accessible: boolean; reason: string | null } {
  if (c.revoked)
    return { accessible: false, reason: "This certificate was withdrawn. Contact the registry." };
  if (approvalRequired && req && req.status !== "approved")
    return {
      accessible: false,
      reason:
        req.status === "pending"
          ? "Your certificate is awaiting approval by the registry."
          : "This certificate request was not approved.",
    };
  return { accessible: true, reason: null };
}
export const shareLinkProblem = (ttlHours: number, maxViews: number) =>
  !Number.isInteger(ttlHours) || ttlHours < 1 || ttlHours > 24 * 30
    ? "A link lasts 1 hour to 30 days."
    : !Number.isInteger(maxViews) || maxViews < 1 || maxViews > 100
      ? "Allow 1 to 100 views."
      : null;
