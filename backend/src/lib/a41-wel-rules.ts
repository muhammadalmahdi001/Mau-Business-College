// A41 WEL — pure rules for student support: difficulty and barrier reports, resources, private messages, confidentiality levels, escalation ladder, reminders, outcome reviews, satisfaction and workload tables.
import type { ReportTable } from "./a40-rpt-rules.js";
const day = 86_400_000;
export const DIFFICULTY_CATEGORIES = [
  "comprehension",
  "workload",
  "language",
  "practical_skills",
  "attendance",
  "resources",
  "assessment_anxiety",
  "other",
] as const;
export const SEVERITIES = ["low", "medium", "high"] as const;
export const difficultyProblem = (o: {
  category: string;
  severity: string;
  description: string;
}) =>
  !(DIFFICULTY_CATEGORIES as readonly string[]).includes(o.category)
    ? "Choose what the difficulty is about."
    : !(SEVERITIES as readonly string[]).includes(o.severity)
      ? "Choose how serious it is."
      : o.description.trim().length < 15
        ? "Say a little more (at least 15 characters) so someone can help."
        : o.description.length > 2000
          ? "Keep it under 2000 characters."
          : null;
export const BARRIERS = [
  "connectivity",
  "device",
  "health",
  "financial",
  "caregiving",
  "transport",
  "disability",
  "language",
  "safety",
  "other",
] as const;
export const barrierProblem = (o: { barrier: string; description: string }) =>
  !(BARRIERS as readonly string[]).includes(o.barrier)
    ? "Choose the kind of barrier."
    : o.description.trim().length < 15
      ? "Describe the barrier (at least 15 characters)."
      : o.description.length > 2000
        ? "Keep it under 2000 characters."
        : null;
/** Barriers that go to the counsellor/registrar only and are never shown to course trainers. */
export const SENSITIVE_BARRIERS = ["health", "safety", "disability", "financial", "caregiving"];
export const ROUTE_BARRIER: Record<string, string> = {
  connectivity: "ICT_ADMIN",
  device: "ICT_ADMIN",
  health: "COUNSELLOR",
  safety: "COUNSELLOR",
  disability: "COUNSELLOR",
  financial: "REGISTRAR",
  caregiving: "COUNSELLOR",
  transport: "PROGRAMME_COORDINATOR",
  language: "PROGRAMME_COORDINATOR",
  other: "COUNSELLOR",
};
export const REPORT_STATES = ["open", "acknowledged", "resolved"] as const;
export const reportMoveProblem = (from: string, to: string, response?: string) =>
  !(REPORT_STATES as readonly string[]).includes(to)
    ? "Unknown status."
    : from === "resolved"
      ? "A resolved report is closed."
      : from === to
        ? `Already ${to}.`
        : to === "open"
          ? "A report cannot be re-opened; the student can send a new one."
          : to === "resolved" && (response ?? "").trim().length < 10
            ? "Write what was done (at least 10 characters) before resolving."
            : null;
export const MAX_OPEN_PER_COURSE = 3;
// Resources
export const RESOURCE_KINDS = [
  "study_skills",
  "time_management",
  "exam_preparation",
  "self_help_guide",
  "support_service",
  "other",
] as const;
export const resourceProblem = (o: {
  kind: string;
  title: string;
  summary: string;
  url?: string | null;
  body?: string | null;
}) =>
  !(RESOURCE_KINDS as readonly string[]).includes(o.kind)
    ? "Unknown resource type."
    : o.title.trim().length < 3 || o.title.length > 120
      ? "Title: 3 to 120 characters."
      : o.summary.trim().length < 10 || o.summary.length > 400
        ? "Summary: 10 to 400 characters."
        : o.url && !/^(https:\/\/|\/)/.test(o.url)
          ? "Links must be https or start with /."
          : !o.url && !(o.body ?? "").trim()
            ? "Add a link or write the content."
            : (o.body ?? "").length > 20000
              ? "Content is too long."
              : null;
export const GUIDE_STEPS_MIN = 3;
export const guideProblem = (o: { title: string; steps: string[] }) =>
  o.title.trim().length < 3
    ? "Give the guide a title."
    : o.steps.length < GUIDE_STEPS_MIN || o.steps.length > 20
      ? `A guide has ${GUIDE_STEPS_MIN} to 20 steps.`
      : o.steps.some((s) => s.trim().length < 5)
        ? "Every step needs a sentence."
        : null;
export const guideBody = (steps: string[]) =>
  steps.map((s, i) => `${i + 1}. ${s.trim()}`).join("\n");
export const guideSteps = (body: string | null) =>
  (body ?? "")
    .split("\n")
    .map((l) => l.replace(/^\d+\.\s*/, "").trim())
    .filter(Boolean);
const CATEGORY_TAG: Record<string, string> = {
  comprehension: "comprehension",
  workload: "time",
  language: "language",
  practical_skills: "practice",
  attendance: "time",
  resources: "resources",
  assessment_anxiety: "exam",
  other: "general",
};
/** Rank resources for one student: resources whose tags match an open difficulty float up; ties by sort order then title. */
export function rankForStudent<T extends { title: string; tags: unknown; sortOrder: number }>(
  rows: T[],
  openCategories: string[],
): (T & { recommended: boolean })[] {
  const want = new Set(openCategories.map((c) => CATEGORY_TAG[c] ?? "general"));
  return rows
    .map((r) => ({ ...r, recommended: ((r.tags as string[]) ?? []).some((t) => want.has(t)) }))
    .sort(
      (a, b) =>
        Number(b.recommended) - Number(a.recommended) ||
        a.sortOrder - b.sortOrder ||
        a.title.localeCompare(b.title),
    );
}
// Time-management plan
export type DueItem = { title: string; dueAt: Date; courseTitle: string; marks: number };
/** A one-week plan: each deadline gets study blocks counted back from the due date, heavier marks get more blocks, nothing is scheduled in the past. */
export function planWeek(items: DueItem[], now: Date, blocksPerDay = 2) {
  const days: { date: string; blocks: { title: string; course: string; minutes: number }[] }[] = [];
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  for (let i = 0; i < 7; i++)
    days.push({ date: new Date(start.getTime() + i * day).toISOString().slice(0, 10), blocks: [] });
  for (const it of [...items].sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())) {
    const left = Math.max(0, Math.ceil((it.dueAt.getTime() - start.getTime()) / day));
    if (left > 7) continue;
    /* due beyond this week: not part of the plan */ const need =
        it.marks >= 40 ? 4 : it.marks >= 20 ? 3 : 2,
      span = Math.min(left, 7);
    if (span === 0) continue;
    let placed = 0;
    for (let d = Math.max(0, span - 1); d >= 0 && placed < need; d--) {
      if (days[d].blocks.length < blocksPerDay) {
        days[d].blocks.push({ title: it.title, course: it.courseTitle, minutes: 50 });
        placed++;
      }
    }
    for (let d = 0; d < span && placed < need; d++)
      if (days[d].blocks.length < blocksPerDay + 1) {
        days[d].blocks.push({ title: it.title, course: it.courseTitle, minutes: 50 });
        placed++;
      }
  }
  return {
    days,
    totalMinutes: days.reduce((n, d) => n + d.blocks.reduce((m, b) => m + b.minutes, 0), 0),
    overloaded: days.filter((d) => d.blocks.length > blocksPerDay).map((d) => d.date),
  };
}
// Exam preparation
export const examCountdown = (scheduledAt: Date, now: Date) => {
  const d = Math.ceil((scheduledAt.getTime() - now.getTime()) / day);
  return {
    daysLeft: d,
    phase:
      d <= 1 ? "final_day" : d <= 7 ? "final_week" : d <= 21 ? "revision" : ("early" as string),
  };
};
export const PHASE_TAGS: Record<string, string[]> = {
  early: ["exam", "study"],
  revision: ["exam", "memory", "practice"],
  final_week: ["exam", "anxiety", "practice"],
  final_day: ["exam", "anxiety"],
};
// Private messages and confidentiality
export const MESSAGE_MAX = 3000;
export const messageProblem = (b: string) =>
  b.trim().length < 2
    ? "Write a message."
    : b.length > MESSAGE_MAX
      ? `Messages can be at most ${MESSAGE_MAX} characters.`
      : null;
export const LEVELS = ["standard", "restricted", "sensitive"] as const;
export const LEVEL_ROLES: Record<string, string[]> = {
  standard: [
    "COUNSELLOR",
    "SUPER_ADMIN",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "REGISTRAR",
    "PROGRAMME_COORDINATOR",
    "DEPARTMENT_HEAD",
    "TRAINER",
  ],
  restricted: ["COUNSELLOR", "SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "REGISTRAR"],
  sensitive: ["COUNSELLOR", "PRINCIPAL"],
};
export const confidentialityProblem = (level: string, reason: string) =>
  !(LEVELS as readonly string[]).includes(level)
    ? "Unknown level."
    : reason.trim().length < 10
      ? "Say why (at least 10 characters)."
      : null;
export const canSeeSupport = (o: {
  actor: { id: string; role: string };
  ownerUserId: string;
  level: string | null;
  handlerIds: string[];
}) =>
  o.actor.id === o.ownerUserId ||
  o.handlerIds.includes(o.actor.id) ||
  (LEVEL_ROLES[o.level ?? "standard"] ?? LEVEL_ROLES.restricted).includes(o.actor.role);
export const maskedForLevel = <T extends { body?: string; description?: string }>(row: T): T => ({
  ...row,
  ...(row.body !== undefined ? { body: "[Restricted]" } : {}),
  ...(row.description !== undefined ? { description: "[Restricted]" } : {}),
});
// Outcome reviews
export const REVIEW_RESULTS = ["improved", "no_change", "worsened", "resolved"] as const;
export const reviewProblem = (o: {
  result: string;
  evidence: string;
  followUpAt?: Date | null;
  now: Date;
}) =>
  !(REVIEW_RESULTS as readonly string[]).includes(o.result)
    ? "Choose a result."
    : o.evidence.trim().length < 15
      ? "Say what you saw (at least 15 characters)."
      : o.followUpAt && o.followUpAt <= o.now
        ? "The follow-up date must be in the future."
        : (o.result === "no_change" || o.result === "worsened") && !o.followUpAt
          ? "Set a follow-up date when the intervention has not worked."
          : null;
// Escalation
export const LADDER = ["PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD", "PRINCIPAL"] as const;
export const nextEscalationRole = (level: number) =>
  LADDER[Math.min(Math.max(level, 1), LADDER.length) - 1];
export const escalationProblem = (o: { level: number; reason: string; openAtLevel: boolean }) =>
  o.level < 1 || o.level > LADDER.length
    ? `Levels are 1 to ${LADDER.length}.`
    : o.reason.trim().length < 15
      ? "Explain why this needs a higher level (at least 15 characters)."
      : o.openAtLevel
        ? "This case is already escalated to that level."
        : null;
export const autoEscalationDue = (
  r: { status: string; severity: string; createdAt: Date },
  now: Date,
) =>
  r.status === "open" &&
  ((r.severity === "high" && now.getTime() - r.createdAt.getTime() > 2 * day) ||
    now.getTime() - r.createdAt.getTime() > 7 * day);
// Reminders
export const REMINDER_KINDS = ["appointment", "follow_up", "resource", "check_in"] as const;
export const reminderProblem = (o: {
  kind: string;
  title: string;
  message: string;
  dueAt: Date;
  now: Date;
}) =>
  !(REMINDER_KINDS as readonly string[]).includes(o.kind)
    ? "Unknown reminder type."
    : o.title.trim().length < 3
      ? "Give the reminder a title."
      : o.message.trim().length < 5
        ? "Write the reminder message."
        : Number.isNaN(o.dueAt.getTime()) || o.dueAt <= o.now
          ? "Choose a future time."
          : o.dueAt.getTime() - o.now.getTime() > 180 * day
            ? "Reminders can be at most 180 days ahead."
            : null;
// Satisfaction
export const SUBJECT_KINDS = [
  "counselling",
  "accommodation",
  "difficulty",
  "barrier",
  "resource",
  "message",
] as const;
export const ratingProblem = (kind: string, rating: number, comment?: string) =>
  !(SUBJECT_KINDS as readonly string[]).includes(kind)
    ? "Unknown kind of support."
    : !Number.isInteger(rating) || rating < 1 || rating > 5
      ? "Rate from 1 to 5."
      : (comment ?? "").length > 1000
        ? "Keep the comment under 1000 characters."
        : null;
export function satisfactionSummary(rows: { subjectKind: string; rating: number }[]) {
  const by = new Map<string, number[]>();
  for (const r of rows) by.set(r.subjectKind, [...(by.get(r.subjectKind) ?? []), r.rating]);
  const all = rows.map((r) => r.rating),
    mean = (a: number[]) =>
      a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 100) / 100 : null;
  return {
    responses: rows.length,
    average: mean(all),
    satisfiedPct: all.length
      ? Math.round((all.filter((x) => x >= 4).length / all.length) * 1000) / 10
      : null,
    byKind: [...by].map(([kind, a]) => ({ kind, responses: a.length, average: mean(a) })),
  };
}
// Workload
export type Case = { team: string; status: string; createdAt: Date; closedAt: Date | null };
export function workloadTable(cases: Case[], now: Date): ReportTable {
  const by = new Map<string, Case[]>();
  for (const c of cases) by.set(c.team, [...(by.get(c.team) ?? []), c]);
  const rows = [...by]
    .map(([team, l]) => {
      const open = l.filter((c) => !c.closedAt),
        closed = l.filter((c) => c.closedAt),
        days = closed.map((c) => ((c.closedAt as Date).getTime() - c.createdAt.getTime()) / day);
      return {
        team,
        received: l.length,
        open: open.length,
        closed: closed.length,
        avgDaysToClose: days.length
          ? Math.round((days.reduce((a, b) => a + b, 0) / days.length) * 10) / 10
          : null,
        oldestOpenDays: open.length
          ? Math.floor((now.getTime() - Math.min(...open.map((c) => c.createdAt.getTime()))) / day)
          : 0,
        over7Days: open.filter((c) => now.getTime() - c.createdAt.getTime() > 7 * day).length,
      };
    })
    .sort((a, b) => b.open - a.open);
  return {
    key: "support-workload",
    title: "Support workload",
    generatedAt: now,
    columns: [
      ["team", "Support area"],
      ["received", "Received"],
      ["open", "Open"],
      ["closed", "Closed"],
      ["avgDaysToClose", "Avg days to close"],
      ["oldestOpenDays", "Oldest open (days)"],
      ["over7Days", "Open over 7 days"],
    ].map(([key, label]) => ({ key, label })),
    rows,
    note: `${cases.length} support cases.`,
  };
}
