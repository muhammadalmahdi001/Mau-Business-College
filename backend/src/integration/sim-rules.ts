// A16 (SIM001–SIM030) — progress, completion, attempt history, cohort report and catalogue for Virtual Business Lab
// work, derived from the rows the Lab already syncs (VirtualLabActivity, VirtualLabAssessmentResult). No database here.
// The Lab's activity vocabulary is dotted ("scenario.started"); an activity counts as a start or a finish by its suffix.

export type ActivityRow = { activityType: string; occurredAt: Date; unitId: string | null };
export type ResultRow = {
  id: string;
  unitId: string;
  outcome: string;
  status: string;
  decidedAt: Date;
  competencyCode: string | null;
  feedback: string | null;
  supersedesResultId: string | null;
};

const FINISH = ["completed", "finished", "submitted", "closed"];
export function classifyActivity(type: string): "started" | "completed" | "other" {
  const last = type.toLowerCase().split(".").pop() ?? "";
  if (last === "started" || last === "opened") return "started";
  if (FINISH.includes(last)) return "completed";
  return "other";
}

/** A29 (SIM021/SIM022): which Lab exercise an activity belongs to, from the first part of its dotted type. */
export type LabFamily = "scenario" | "accounting" | "other";
const SCENARIO = ["scenario", "business", "company", "market", "simulation", "decision"];
const ACCOUNTING = [
  "accounting",
  "ledger",
  "journal",
  "trial_balance",
  "trialbalance",
  "invoice",
  "bank",
  "reconciliation",
  "payroll",
  "bookkeeping",
  "transaction",
];
export function activityFamily(type: string): LabFamily {
  const first = type
    .toLowerCase()
    .split(".")[0]
    .replace(/[\s-]+/g, "_");
  if (ACCOUNTING.includes(first)) return "accounting";
  if (SCENARIO.includes(first)) return "scenario";
  return "other";
}
/** Started / finished counts per exercise family, so a student sees scenario work and accounting work separately. */
export function familyProgress(activities: ActivityRow[]) {
  const out: Record<LabFamily, { started: number; completed: number; lastAt: Date | null }> = {
    scenario: { started: 0, completed: 0, lastAt: null },
    accounting: { started: 0, completed: 0, lastAt: null },
    other: { started: 0, completed: 0, lastAt: null },
  };
  for (const a of activities) {
    const f = out[activityFamily(a.activityType)];
    const k = classifyActivity(a.activityType);
    if (k === "started") f.started++;
    else if (k === "completed") f.completed++;
    if (!f.lastAt || a.occurredAt > f.lastAt) f.lastAt = a.occurredAt;
  }
  return out;
}

export type ProgressStatus =
  | "not_started"
  | "in_progress"
  | "awaiting_review"
  | "competent"
  | "not_yet_competent";

/** One student's state in one unit's lab work. An approved result is authoritative; otherwise activity decides. */
export function unitProgress(activities: ActivityRow[], results: ResultRow[]) {
  const kinds = activities.map((a) => classifyActivity(a.activityType));
  const live = results.filter((r) => r.status !== "REJECTED");
  const ordered = [...live].sort((a, b) => a.decidedAt.getTime() - b.decidedAt.getTime());
  const latest = ordered[ordered.length - 1] ?? null;
  const approved = [...ordered].reverse().find((r) => r.status === "APPROVED") ?? null;
  const lastActivityAt = activities.reduce<Date | null>(
    (m, a) => (!m || a.occurredAt > m ? a.occurredAt : m),
    null,
  );
  let status: ProgressStatus = "not_started";
  if (approved) status = approved.outcome === "COMPETENT" ? "competent" : "not_yet_competent";
  else if (latest?.status === "PENDING_APPROVAL") status = "awaiting_review";
  else if (activities.length) status = "in_progress";
  return {
    status,
    activities: activities.length,
    started: kinds.filter((k) => k === "started").length,
    completed: kinds.filter((k) => k === "completed").length,
    attempts: ordered.length,
    latestOutcome: latest?.outcome ?? null,
    lastActivityAt,
    families: familyProgress(activities),
    percentComplete: status === "competent" ? 100 : status === "not_started" ? 0 : null, // no authoritative denominator for the rest
  };
}

/** Attempts oldest first, each flagged when a later result superseded it. */
export function attemptHistory(results: ResultRow[]) {
  const superseded = new Set(results.map((r) => r.supersedesResultId).filter(Boolean) as string[]);
  return [...results]
    .sort((a, b) => a.decidedAt.getTime() - b.decidedAt.getTime())
    .map((r, i) => ({
      attemptNo: i + 1,
      resultId: r.id,
      outcome: r.outcome,
      status: r.status,
      decidedAt: r.decidedAt,
      competencyCode: r.competencyCode,
      feedback: r.status === "APPROVED" || r.status === "REVERSED" ? r.feedback : null, // feedback is shown once a person has reviewed the result
      superseded: superseded.has(r.id),
    }));
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Cohort report for a unit: who is active, how many are competent, how many attempts it took. */
export function cohortReport(
  students: { studentId: string; activities: ActivityRow[]; results: ResultRow[] }[],
) {
  const per = students.map((s) => ({
    studentId: s.studentId,
    ...unitProgress(s.activities, s.results),
    results: s.results,
  }));
  const by = (st: ProgressStatus) => per.filter((p) => p.status === st).length;
  const competent = per.filter((p) => p.status === "competent");
  const attemptsToCompetent = competent
    .map((p) => {
      const ordered = [...p.results]
        .filter((r) => r.status !== "REJECTED")
        .sort((a, b) => a.decidedAt.getTime() - b.decidedAt.getTime());
      const idx = ordered.findIndex((r) => r.status === "APPROVED" && r.outcome === "COMPETENT");
      return idx + 1;
    })
    .filter((n) => n > 0);
  const started = per.length - by("not_started");
  return {
    students: per.length,
    started,
    notStarted: by("not_started"),
    inProgress: by("in_progress"),
    awaitingReview: by("awaiting_review"),
    competent: by("competent"),
    notYetCompetent: by("not_yet_competent"),
    competentPercentOfStarted: started ? r1((competent.length / started) * 100) : null,
    avgAttemptsToCompetent: attemptsToCompetent.length
      ? r1(attemptsToCompetent.reduce((a, b) => a + b, 0) / attemptsToCompetent.length)
      : null,
  };
}

/** The activity types the Lab has actually reported, with counts — the catalogue of practical activities in use. */
export function activityCatalogue(rows: ActivityRow[]) {
  const m = new Map<
    string,
    {
      activityType: string;
      kind: string;
      count: number;
      units: Set<string>;
      firstSeen: Date;
      lastSeen: Date;
    }
  >();
  for (const a of rows) {
    const e = m.get(a.activityType) ?? {
      activityType: a.activityType,
      kind: classifyActivity(a.activityType),
      count: 0,
      units: new Set<string>(),
      firstSeen: a.occurredAt,
      lastSeen: a.occurredAt,
    };
    e.count++;
    if (a.unitId) e.units.add(a.unitId);
    if (a.occurredAt < e.firstSeen) e.firstSeen = a.occurredAt;
    if (a.occurredAt > e.lastSeen) e.lastSeen = a.occurredAt;
    m.set(a.activityType, e);
  }
  return [...m.values()]
    .map((e) => ({
      activityType: e.activityType,
      kind: e.kind,
      family: activityFamily(e.activityType),
      count: e.count,
      units: e.units.size,
      firstSeen: e.firstSeen,
      lastSeen: e.lastSeen,
    }))
    .sort((a, b) => b.count - a.count || a.activityType.localeCompare(b.activityType));
}

/**
 * A21 (SIM012) — may this person turn this assessment into the unit's Virtual Lab task?
 * The task IS the unit's gradebook mapping: the lab result lands in this assessment. A trainer may only point it at an
 * assessment of a course they teach on that unit; the assessment must belong to the unit.
 */
export function labTaskProblem(f: {
  assessmentUnitId: string | null;
  unitId: string;
  mayTeachAssessmentCourse: boolean;
  assessmentIsDraft: boolean;
}): string | null {
  if (!f.assessmentUnitId || f.assessmentUnitId !== f.unitId)
    return "That assessment does not belong to a course on this unit.";
  if (!f.mayTeachAssessmentCourse)
    return "You can only set a lab task on an assessment in a course you teach.";
  if (f.assessmentIsDraft)
    return "Publish the assessment before setting it as a lab task, so students can see it.";
  return null;
}

/** A21 (SIM012) — what a student sees for one assigned lab task. */
export function labTaskView(
  t: {
    unitCode: string;
    unitTitle: string;
    assessmentTitle: string;
    dueAt: Date | null;
    status: string;
  },
  now: Date = new Date(),
) {
  const overdue =
    !!t.dueAt &&
    t.dueAt.getTime() < now.getTime() &&
    t.status !== "competent" &&
    t.status !== "awaiting_review";
  return { ...t, overdue };
}
