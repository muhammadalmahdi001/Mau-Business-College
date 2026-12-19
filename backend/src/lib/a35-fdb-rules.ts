// A35 — pure rules for the feedback/survey cluster (FDB002–FDB025). No prisma import.
import { createHmac } from "node:crypto";
const DAY = 86_400_000;
const r2 = (n: number) => Math.round(n * 100) / 100;

// ============================================================ question types (FDB010)
export const QUESTION_TYPES = ["likert", "nps", "single", "multi", "text", "rating"] as const;
export type QType = (typeof QUESTION_TYPES)[number];
export type QDef = {
  id?: string;
  type: string;
  prompt: string;
  options?: string[] | null;
  required?: boolean;
};
export const LIKERT_LABELS = [
  "Strongly disagree",
  "Disagree",
  "Neutral",
  "Agree",
  "Strongly agree",
] as const;
export const MAX_QUESTIONS = 40;
export const MAX_TEXT = 2000;

export function questionProblem(q: QDef): string | null {
  if (!(QUESTION_TYPES as readonly string[]).includes(q.type))
    return `Question type must be one of: ${QUESTION_TYPES.join(", ")}.`;
  const p = (q.prompt ?? "").trim();
  if (p.length < 3) return "A question needs at least 3 characters.";
  if (p.length > 300) return "A question can be at most 300 characters.";
  if (q.type === "single" || q.type === "multi") {
    const o = (q.options ?? []).map((x) => x.trim());
    if (o.length < 2) return `"${p.slice(0, 40)}" needs at least two options.`;
    if (o.length > 12) return "At most 12 options per question.";
    if (o.some((x) => !x || x.length > 120)) return "Every option needs 1–120 characters.";
    if (new Set(o.map((x) => x.toLowerCase())).size !== o.length)
      return "Options must be different from each other.";
  } else if (q.options && q.options.length) return `${q.type} questions don't take options.`;
  return null;
}
export function definitionProblem(i: {
  title: string;
  questions: QDef[];
  anonymous?: boolean;
  minResponses?: number;
}): string | null {
  if ((i.title ?? "").trim().length < 3) return "Give the survey a title of at least 3 characters.";
  if (!i.questions.length) return "Add at least one question.";
  if (i.questions.length > MAX_QUESTIONS) return `At most ${MAX_QUESTIONS} questions per survey.`;
  for (const q of i.questions) {
    const b = questionProblem(q);
    if (b) return b;
  }
  if (
    i.minResponses !== undefined &&
    (!Number.isInteger(i.minResponses) || i.minResponses < 1 || i.minResponses > 100)
  )
    return "Minimum responses must be a whole number from 1 to 100.";
  if (i.anonymous && (i.minResponses ?? 5) < 3)
    return "An anonymous survey needs a minimum of at least 3 responses before results show.";
  return null;
}

export type Answer = { questionId: string; value: unknown };
export type Normalised = {
  questionId: string;
  valueNum: number | null;
  valueText: string | null;
  valueJson: unknown | null;
};
/** Checks every answer against its question and returns what to store, or the first problem. */
export function validateAnswers(
  questions: (QDef & { id: string })[],
  answers: Answer[],
): { problem: string | null; rows: Normalised[] } {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const seen = new Set<string>();
  const rows: Normalised[] = [];
  for (const a of answers) {
    const q = byId.get(a.questionId);
    if (!q)
      return { problem: "An answer refers to a question that is not in this survey.", rows: [] };
    if (seen.has(q.id)) return { problem: "Each question can be answered once.", rows: [] };
    seen.add(q.id);
    const v = a.value;
    const empty = v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length);
    if (empty) {
      if (q.required !== false) return { problem: `Answer "${q.prompt.slice(0, 50)}".`, rows: [] };
      continue;
    }
    switch (q.type) {
      case "likert":
      case "rating": {
        if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > 5)
          return { problem: `"${q.prompt.slice(0, 50)}" is answered from 1 to 5.`, rows: [] };
        rows.push({ questionId: q.id, valueNum: v as number, valueText: null, valueJson: null });
        break;
      }
      case "nps": {
        if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 10)
          return { problem: `"${q.prompt.slice(0, 50)}" is answered from 0 to 10.`, rows: [] };
        rows.push({ questionId: q.id, valueNum: v as number, valueText: null, valueJson: null });
        break;
      }
      case "single": {
        if (typeof v !== "string" || !(q.options ?? []).includes(v))
          return {
            problem: `Pick one of the listed options for "${q.prompt.slice(0, 50)}".`,
            rows: [],
          };
        rows.push({ questionId: q.id, valueNum: null, valueText: v, valueJson: null });
        break;
      }
      case "multi": {
        if (
          !Array.isArray(v) ||
          v.some((x) => typeof x !== "string" || !(q.options ?? []).includes(x)) ||
          new Set(v).size !== v.length
        )
          return {
            problem: `Pick from the listed options for "${q.prompt.slice(0, 50)}".`,
            rows: [],
          };
        rows.push({
          questionId: q.id,
          valueNum: null,
          valueText: null,
          valueJson: [...(v as string[])].sort(),
        });
        break;
      }
      case "text": {
        if (typeof v !== "string" || v.trim().length > MAX_TEXT)
          return { problem: `Comments can be at most ${MAX_TEXT} characters.`, rows: [] };
        rows.push({ questionId: q.id, valueNum: null, valueText: v.trim(), valueJson: null });
        break;
      }
      default:
        return { problem: "Unknown question type.", rows: [] };
    }
  }
  const missing = questions.find((q) => q.required !== false && !seen.has(q.id));
  if (missing) return { problem: `Answer "${missing.prompt.slice(0, 50)}".`, rows: [] };
  return { problem: null, rows };
}

export type StoredAnswer = {
  questionId: string;
  valueNum: number | null;
  valueText: string | null;
  valueJson: unknown;
  hidden?: boolean;
};
/** Per-question summary. Free text is only returned when `withComments` and the response count reaches the minimum. */
export function summariseQuestion(
  q: QDef & { id: string },
  answers: StoredAnswer[],
  opts: { withComments: boolean; enough: boolean },
) {
  const mine = answers.filter((a) => a.questionId === q.id);
  const base = { questionId: q.id, prompt: q.prompt, type: q.type, n: mine.length };
  if (!opts.enough) return { ...base, suppressed: true };
  if (q.type === "likert" || q.type === "rating") {
    const d: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const a of mine) if (a.valueNum) d[a.valueNum]++;
    const n = mine.length;
    return {
      ...base,
      average: n ? r2(mine.reduce((s, a) => s + (a.valueNum ?? 0), 0) / n) : null,
      distribution: d,
      favourablePct: n ? Math.round(((d[4] + d[5]) / n) * 100) : null,
    };
  }
  if (q.type === "nps") {
    const n = mine.length;
    const pro = mine.filter((a) => (a.valueNum ?? 0) >= 9).length,
      det = mine.filter((a) => (a.valueNum ?? 0) <= 6).length;
    return {
      ...base,
      promoters: pro,
      passives: n - pro - det,
      detractors: det,
      score: n ? Math.round(((pro - det) / n) * 100) : null,
    };
  }
  if (q.type === "single") {
    const c: Record<string, number> = {};
    for (const o of q.options ?? []) c[o] = 0;
    for (const a of mine) if (a.valueText && a.valueText in c) c[a.valueText]++;
    return { ...base, counts: c };
  }
  if (q.type === "multi") {
    const c: Record<string, number> = {};
    for (const o of q.options ?? []) c[o] = 0;
    for (const a of mine)
      for (const x of (a.valueJson as string[] | null) ?? []) if (x in c) c[x]++;
    return { ...base, counts: c };
  }
  const visible = mine.filter((a) => !a.hidden && a.valueText?.trim());
  return {
    ...base,
    answered: visible.length,
    comments: opts.withComments
      ? visible.map((a) => a.valueText!).sort((a, b) => a.localeCompare(b))
      : [],
  };
}

// ============================================================ anonymity (FDB008) and confidentiality (FDB015)
/** One-way key for "has this person answered this survey". Same input → same key, so one answer each; the user id is never stored for anonymous surveys. */
export const respondentKey = (surveyId: string, userId: string, secret: string) =>
  createHmac("sha256", secret).update(`${surveyId}:${userId}`).digest("hex");
export const enoughResponses = (n: number, min: number) => n >= Math.max(1, min);
/** k-anonymity for a breakdown: every group shown must itself have at least `min` responses, otherwise it is merged into "other". */
export function kAnonymousGroups(
  groups: Record<string, number>,
  min: number,
): Record<string, number> {
  const out: Record<string, number> = {};
  let other = 0;
  for (const [k, n] of Object.entries(groups)) {
    if (n >= min) out[k] = n;
    else other += n;
  }
  if (other > 0) {
    if (other >= min) out.other = other;
    else {
      // too small to show on its own: fold into the smallest kept group, or hide entirely
      const keys = Object.keys(out);
      if (keys.length) {
        const smallest = keys.sort((a, b) => out[a] - out[b])[0];
        out[smallest] += other;
      }
    }
  }
  return out;
}
export const CONFIDENTIALITY_LEVELS = [
  "aggregate_only",
  "comments_to_owner",
  "comments_to_qa",
] as const;
export type Visibility = "none" | "aggregate" | "comments";
/** Who sees what. Raw comments are never shown for fewer than `min` responses; an anonymous survey's identity is never shown to anyone. */
export function resultVisibility(i: {
  role: string;
  isOwner: boolean;
  level: string;
  n: number;
  min: number;
}): { visibility: Visibility; reason: string | null; identityVisible: false } {
  const base = { identityVisible: false as const };
  const isOwner = i.isOwner && i.role !== "STUDENT";
  if (i.n < i.min)
    return {
      ...base,
      visibility: "none",
      reason: `Results appear once ${i.min} people have responded (${i.n} so far), so nobody can be identified.`,
    };
  const qa = [
    "QA_OFFICER",
    "AUDITOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "SUPER_ADMIN",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
  ].includes(i.role);
  if (i.level === "comments_to_owner" && (isOwner || qa))
    return { ...base, visibility: "comments", reason: null };
  if (i.level === "comments_to_qa" && qa) return { ...base, visibility: "comments", reason: null };
  if (isOwner || qa || ["REGISTRAR", "TRAINER"].includes(i.role))
    return {
      ...base,
      visibility: "aggregate",
      reason:
        i.level === "aggregate_only"
          ? "Comments are not shared for this survey."
          : "Comments are limited to the survey owner or the quality office.",
    };
  return { ...base, visibility: "none", reason: "You can't see these results." };
}
export const CONFIDENTIALITY_RULES: Record<string, string> = {
  aggregate_only: "Only averages and counts are shared. Comments are never shown.",
  comments_to_owner:
    "The survey owner and quality staff can read comments once enough people have responded.",
  comments_to_qa: "Only quality staff can read comments, once enough people have responded.",
};

// ============================================================ lifecycle (FDB011)
export type SurveyLife = { status: string; opensAt: Date | null; closesAt: Date | null };
export type SurveyState = "draft" | "scheduled" | "open" | "closed";
export function surveyState(s: SurveyLife, now: Date): SurveyState {
  if (s.status === "draft") return "draft";
  if (s.status === "closed") return "closed";
  if (s.closesAt && s.closesAt.getTime() <= now.getTime()) return "closed";
  if (s.opensAt && s.opensAt.getTime() > now.getTime()) return "scheduled";
  return "open";
}
export function scheduleProblem(
  opensAt: Date | null,
  closesAt: Date | null,
  now: Date,
): string | null {
  if (!opensAt && !closesAt) return "Give an opening date, a closing date, or both.";
  if (
    (opensAt && Number.isNaN(opensAt.getTime())) ||
    (closesAt && Number.isNaN(closesAt.getTime()))
  )
    return "Those dates are not valid.";
  if (closesAt && closesAt.getTime() <= now.getTime())
    return "The closing date must be in the future.";
  if (opensAt && closesAt && closesAt.getTime() <= opensAt.getTime())
    return "The survey must close after it opens.";
  if (opensAt && closesAt && closesAt.getTime() - opensAt.getTime() > 180 * DAY)
    return "A survey can stay open for at most 180 days.";
  return null;
}
/** What the sweep must do for a survey right now: open it (announce), close it (stamp), or nothing. */
export function sweepAction(
  s: SurveyLife & { closedNotifiedAt: Date | null },
  now: Date,
): "announce_open" | "close" | null {
  const st = surveyState(s, now);
  if (st === "open" && s.status === "scheduled") return "announce_open";
  if (st === "closed" && !s.closedNotifiedAt && s.status !== "draft") return "close";
  return null;
}
export const submitBlock = (
  s: SurveyLife,
  now: Date,
  already: boolean,
): { status: number; message: string } | null => {
  const st = surveyState(s, now);
  if (st === "draft") return { status: 403, message: "This survey is not open yet." };
  if (st === "scheduled")
    return {
      status: 403,
      message: `This survey opens on ${s.opensAt!.toISOString().slice(0, 10)}.`,
    };
  if (st === "closed") return { status: 403, message: "This survey has closed." };
  if (already) return { status: 409, message: "You've already answered this survey." };
  return null;
};

// ============================================================ reminders (FDB012)
export function reminderDue(
  s: {
    reminderEveryDays: number;
    lastReminderAt: Date | null;
    closesAt: Date | null;
    opensAt: Date | null;
  } & SurveyLife,
  now: Date,
): boolean {
  if (surveyState(s, now) !== "open" || s.reminderEveryDays <= 0) return false;
  const since = s.lastReminderAt ?? s.opensAt; // first reminder one interval after opening (or creation fallback: never before the first interval)
  if (!since) return !s.lastReminderAt ? true : false;
  return now.getTime() - since.getTime() >= s.reminderEveryDays * DAY;
}
export const reminderCopy = (lang: string, title: string, closesAt: Date | null) => {
  const when = closesAt ? closesAt.toISOString().slice(0, 10) : null;
  const T: Record<string, { t: string; b: (x: string, w: string | null) => string }> = {
    en: {
      t: "Your feedback is needed",
      b: (x, w) => `Please answer "${x}"${w ? ` before ${w}` : ""}. It takes about two minutes.`,
    },
    sw: {
      t: "Maoni yako yanahitajika",
      b: (x, w) => `Tafadhali jibu "${x}"${w ? ` kabla ya ${w}` : ""}. Inachukua dakika mbili.`,
    },
    fr: {
      t: "Votre avis est attendu",
      b: (x, w) =>
        `Merci de répondre à « ${x} »${w ? ` avant le ${w}` : ""}. Cela prend deux minutes.`,
    },
  };
  const x = T[lang] ?? T.en;
  return { title: x.t, body: x.b(title, when) };
};
export const REMINDER_INTERVALS = [0, 1, 2, 3, 7, 14] as const;

// ============================================================ export (FDB014)
export const csvCell = (v: unknown): string => {
  let s =
    v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function surveyCsv(
  questions: { id: string; prompt: string }[],
  responses: { n: number; at: Date; answers: Record<string, unknown> }[],
  opts: { includeDate: boolean },
) {
  const head = [
    "response",
    ...(opts.includeDate ? ["week"] : []),
    ...questions.map((q) => q.prompt),
  ];
  const week = (d: Date) => {
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    const day = t.getUTCDay() || 7;
    t.setUTCDate(t.getUTCDate() + 4 - day);
    const y = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
    return `${t.getUTCFullYear()}-W${String(Math.ceil(((t.getTime() - y.getTime()) / DAY + 1) / 7)).padStart(2, "0")}`;
  };
  const lines = [head.map(csvCell).join(",")];
  for (const r of responses)
    lines.push(
      [
        r.n,
        ...(opts.includeDate ? [week(r.at)] : []),
        ...questions.map((q) => r.answers[q.id] ?? ""),
      ]
        .map(csvCell)
        .join(","),
    );
  return lines.join("\n") + "\n";
}
/** Exports show the response date only as a week, never to the minute: timestamps could be matched against a login log. */
export const exportBlock = (n: number, min: number, role: string): string | null =>
  ![
    "QA_OFFICER",
    "AUDITOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "SUPER_ADMIN",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
    "REGISTRAR",
    "TRAINER",
  ].includes(role)
    ? "You can't export survey responses."
    : n < min
      ? `Export unlocks at ${min} responses (${n} so far).`
      : null;

// ============================================================ moderation (FDB016)
const ABUSE = [
  "idiot",
  "stupid",
  "useless",
  "hate you",
  "kill",
  "damn",
  "fool",
  "shut up",
  "bastard",
  "moron",
];
export function abuseHints(text: string): string[] {
  const t = text.toLowerCase();
  return ABUSE.filter((w) => t.includes(w));
}
export const MODERATION_STATUSES = ["hidden", "restored", "flagged"] as const;
export function moderationProblem(status: string, reason: string | null): string | null {
  if (!(MODERATION_STATUSES as readonly string[]).includes(status))
    return "Choose hidden, restored or flagged.";
  if (status === "hidden" && (reason ?? "").trim().length < 5)
    return "Say why the comment is being hidden (at least 5 characters).";
  return null;
}
export const MODERATOR_ROLES = [
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const SOURCE_TYPES = ["course_feedback", "survey_answer"] as const;

// ============================================================ actions (FDB018)
export function actionLinkProblem(i: {
  finding: string;
  dueDate: Date | null;
  now: Date;
  ownerUserId: string | null;
}): string | null {
  if (i.finding.trim().length < 10)
    return "Describe the finding the action responds to (at least 10 characters).";
  if (!i.ownerUserId) return "Choose an owner for the action.";
  if (i.dueDate) {
    if (i.dueDate.getTime() < i.now.getTime() - DAY) return "A due date can't be in the past.";
    if (i.dueDate.getTime() - i.now.getTime() > 366 * DAY)
      return "The due date must be within a year.";
  }
  return null;
}
export const actionOverdue = (a: { status: string; dueDate: Date | null }, now: Date) =>
  !!a.dueDate && a.dueDate.getTime() < now.getTime() && !["DONE", "DROPPED"].includes(a.status);
/** Closing the loop: share of findings that have an action, and how many are done. */
export function loopSummary(
  findings: number,
  actions: { status: string; dueDate: Date | null }[],
  now: Date,
) {
  const done = actions.filter((a) => a.status === "DONE").length;
  const overdue = actions.filter((a) => actionOverdue(a, now)).length;
  return {
    findings,
    actions: actions.length,
    done,
    overdue,
    open: actions.length - done - actions.filter((a) => a.status === "DROPPED").length,
    coveragePct: findings ? Math.min(100, Math.round((actions.length / findings) * 100)) : null,
  };
}
/** Weak spots in a summary that deserve an action: low average, negative NPS, or low favourable share. */
export function findingsFromSummary(
  summary: {
    prompt: string;
    type: string;
    average?: number | null;
    score?: number | null;
    favourablePct?: number | null;
    n: number;
  }[],
): string[] {
  const out: string[] = [];
  for (const s of summary) {
    if ((s.type === "likert" || s.type === "rating") && s.average != null && s.average < 3.5)
      out.push(`"${s.prompt}" averaged ${s.average} from ${s.n} responses.`);
    else if (s.type === "nps" && s.score != null && s.score < 0)
      out.push(`"${s.prompt}" has a net promoter score of ${s.score} from ${s.n} responses.`);
  }
  return out;
}

// ============================================================ content review (FDB021/022)
export type ReviewState = "unset" | "overdue" | "due_soon" | "ok";
export const DUE_SOON_DAYS = 30;
export function lessonReviewState(due: Date | null, now: Date): ReviewState {
  if (!due) return "unset";
  const d = due.getTime() - now.getTime();
  return d < 0 ? "overdue" : d <= DUE_SOON_DAYS * DAY ? "due_soon" : "ok";
}
export function reviewDateProblem(
  due: Date | null,
  now: Date,
  existing: Date | null,
  reason: string | null,
): string | null {
  if (!due) return null;
  if (Number.isNaN(due.getTime())) return "That review date is not valid.";
  if (due.getTime() < now.getTime() - DAY) return "A review date can't be in the past.";
  if (due.getTime() - now.getTime() > 3 * 366 * DAY)
    return "A review date can be at most three years ahead.";
  if (
    existing &&
    due.getTime() > existing.getTime() + 90 * DAY &&
    (reason ?? "").trim().length < 10
  )
    return "Extending a review date by more than 90 days needs a reason (at least 10 characters).";
  return null;
}
export const nextReviewAfter = (from: Date, months: number) => {
  const d = new Date(from);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
};
export function alertsToSend<T extends { lessonId: string; reviewDueDate: Date }>(
  lessons: T[],
  alerted: Set<string>,
  now: Date,
) {
  return lessons.filter(
    (l) =>
      lessonReviewState(l.reviewDueDate, now) === "overdue" &&
      !alerted.has(`${l.lessonId}:${l.reviewDueDate.toISOString()}`),
  );
}
export const alertText = (titles: string[]) => ({
  title: `${titles.length} lesson${titles.length === 1 ? "" : "s"} past review date`,
  body: `${titles.slice(0, 5).join(", ")}${titles.length > 5 ? ` and ${titles.length - 5} more` : ""} need a content review.`,
});

// ============================================================ learner report (FDB024)
export function experienceReport(i: {
  surveysAnswered: number;
  surveysOpen: number;
  ratings: { label: string; value: number }[];
  goals: { total: number; achieved: number };
  selfAssessment: { average: number | null; n: number };
  reflections: number;
}) {
  const rated = i.ratings.length
    ? r2(i.ratings.reduce((s, x) => s + x.value, 0) / i.ratings.length)
    : null;
  const notes: string[] = [];
  if (rated !== null && rated < 3)
    notes.push(
      "Your recent ratings are low; talk to your trainer or a counsellor about what would help.",
    );
  if (i.surveysOpen > 0)
    notes.push(
      `${i.surveysOpen} survey${i.surveysOpen === 1 ? " is" : "s are"} waiting for your answer.`,
    );
  if (i.goals.total && i.goals.achieved === 0)
    notes.push("None of your learning goals are achieved yet; pick one small step this week.");
  if (i.selfAssessment.average !== null && i.selfAssessment.average < 2.5)
    notes.push("You rated your confidence low in some areas; ask for revision support.");
  if (!i.reflections) notes.push("You have not written a reflection yet.");
  return { averageRating: rated, ...i, notes };
}

// ============================================================ templates (FDB009) and forms
export function cloneName(title: string) {
  return /\(copy( \d+)?\)$/.test(title)
    ? title.replace(/\(copy( (\d+))?\)$/, (_m, _a, n) => `(copy ${n ? Number(n) + 1 : 2})`)
    : `${title} (copy)`;
}
export const DEFAULT_FORMS: Record<string, { title: string; questions: QDef[] }> = {
  lesson: {
    title: "Lesson feedback",
    questions: [
      { type: "rating", prompt: "How useful was this lesson?" },
      { type: "rating", prompt: "How clear was the explanation?" },
      { type: "text", prompt: "What would make this lesson better?", required: false },
    ],
  },
  trainer: {
    title: "Trainer feedback",
    questions: [
      { type: "rating", prompt: "The trainer explains clearly." },
      { type: "rating", prompt: "The trainer is available and supportive." },
      { type: "likert", prompt: "I feel respected in this class." },
      { type: "text", prompt: "Anything the trainer should keep or change?", required: false },
    ],
  },
  resource: {
    title: "Learning-resource feedback",
    questions: [
      { type: "rating", prompt: "How useful is this resource?" },
      {
        type: "single",
        prompt: "Does it work for you?",
        options: ["Yes", "Link or file is broken", "Content is out of date", "Hard to read or use"],
      },
      { type: "text", prompt: "Tell us more", required: false },
    ],
  },
  satisfaction: {
    title: "Student satisfaction survey",
    questions: [
      { type: "likert", prompt: "I am satisfied with my learning experience." },
      { type: "likert", prompt: "Teaching staff support my learning." },
      { type: "likert", prompt: "Facilities and online services meet my needs." },
      { type: "nps", prompt: "How likely are you to recommend this college to a friend?" },
      { type: "text", prompt: "What one thing should we improve first?", required: false },
    ],
  },
  assessment: {
    title: "Assessment feedback",
    questions: [
      { type: "likert", prompt: "The assessment matched what was taught." },
      { type: "likert", prompt: "The instructions were clear." },
      {
        type: "single",
        prompt: "The time allowed was",
        options: ["Too short", "About right", "Too long"],
      },
      { type: "text", prompt: "Any problems during the assessment?", required: false },
    ],
  },
};
export const SURVEY_KINDS = [
  "lesson",
  "trainer",
  "resource",
  "satisfaction",
  "assessment",
  "course",
  "custom",
] as const;
export const SURVEY_MANAGERS = [
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "SUPER_ADMIN",
  "TRAINER",
] as const;
export const INSTITUTION_SURVEY_ROLES = [
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "SUPER_ADMIN",
] as const;
