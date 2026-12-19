// A6b (CMP012, CMP014, CMP015, CMP023–CMP026, CMP028, CMP033) — curriculum coverage, competency completion, evidence
// sufficiency and outcome-attainment calculations. Pure (no database imports), so the arithmetic is unit-testable.
//
// Gaps these close: the "coverage insights" were one pass/fail check (units without outcomes); there was no report of which
// outcomes are ever assessed, which competencies no unit teaches, how many students have completed each competency, whether
// the evidence behind a "competent" record is enough, or how students actually perform per outcome.

export const LEVELS = ["developing", "competent", "advanced"] as const;
export type Level = (typeof LEVELS)[number];
const RANK: Record<string, number> = { developing: 1, competent: 2, advanced: 3 };
export const levelRank = (l: string | null | undefined) => RANK[l ?? ""] ?? 0;
export const isAchieved = (l: string | null | undefined) => levelRank(l) >= 2;

const pct = (n: number, d: number): number | null =>
  d > 0 ? Math.round(Math.min(100, (n / d) * 100) * 10) / 10 : null;

// ----- rules used by the write paths ----------------------------------------

/** Accepted evidence can raise a competency level but never silently lower one a trainer already awarded. */
export function mergeAward(existing: string | null | undefined, awarded: string): Level {
  return (levelRank(existing) > levelRank(awarded) ? existing : awarded) as Level;
}

export function reviewProblem(
  currentStatus: string,
  decision: "accepted" | "rejected",
  note: string | null | undefined,
): string | null {
  if (currentStatus !== "pending")
    return `This evidence was already ${currentStatus}; submit new evidence instead of changing a past decision.`;
  if (decision === "rejected" && (note ?? "").trim().length < 5)
    return "Say why the evidence is not sufficient (at least 5 characters) so the student can fix it.";
  return null;
}

export function competencyNameProblem(
  name: string,
  siblingNames: string[],
  selfName?: string,
): string | null {
  const n = name.trim().toLowerCase();
  if (n.length < 2) return "A competency needs a name.";
  if (
    siblingNames.some(
      (s) =>
        s.trim().toLowerCase() === n &&
        s.trim().toLowerCase() !== (selfName ?? "").trim().toLowerCase(),
    )
  ) {
    return "This programme already has a competency with that name.";
  }
  return null;
}

/**
 * New unit set for a competency. Admin-level callers replace the whole set (allowed = null). A trainer may only change the
 * units they teach: every other unit keeps whatever mapping it already has, so one trainer's save cannot wipe another's.
 */
export function scopedUnitMapping(
  current: string[],
  requested: string[],
  allowedUnitIds: ReadonlySet<string> | null,
): { next: string[]; rejected: string[] } {
  const want = [...new Set(requested)];
  if (allowedUnitIds === null) return { next: want, rejected: [] };
  const rejected = want.filter((id) => !allowedUnitIds.has(id) && !current.includes(id));
  const keptOutside = current.filter((id) => !allowedUnitIds.has(id));
  const insideWanted = want.filter((id) => allowedUnitIds.has(id));
  return { next: [...new Set([...keptOutside, ...insideWanted])], rejected };
}

/** Units outside the competency's programme cannot be mapped to it. */
export function unitsOutsideProgramme(
  unitIds: string[],
  unitProgramme: ReadonlyMap<string, string>,
  programmeId: string,
): string[] {
  return unitIds.filter((id) => unitProgramme.get(id) !== programmeId);
}

// ----- coverage (CMP023, CMP024, CMP025) -------------------------------------

export type UnitFacts = {
  id: string;
  code: string;
  title: string;
  outcomes: { id: string; code: string; description: string; assessedQuestionCount: number }[];
  competencyIds: string[];
  courseCount: number;
  assessmentCount: number;
};

export type UnitCoverage = {
  unitId: string;
  code: string;
  title: string;
  outcomes: number;
  outcomesAssessed: number;
  outcomeCoveragePercent: number | null;
  unassessedOutcomes: { id: string; code: string; description: string }[];
  competenciesMapped: number;
  courses: number;
  assessments: number;
  gaps: string[];
};

export function unitCoverage(u: UnitFacts): UnitCoverage {
  const unassessed = u.outcomes.filter((o) => o.assessedQuestionCount === 0);
  const assessed = u.outcomes.length - unassessed.length;
  const gaps: string[] = [];
  if (u.outcomes.length === 0) gaps.push("No learning outcomes defined.");
  else if (unassessed.length)
    gaps.push(
      `${unassessed.length} of ${u.outcomes.length} outcomes have no question mapped to them.`,
    );
  if (u.competencyIds.length === 0) gaps.push("Not mapped to any competency.");
  if (u.courseCount === 0) gaps.push("No course delivers this unit.");
  return {
    unitId: u.id,
    code: u.code,
    title: u.title,
    outcomes: u.outcomes.length,
    outcomesAssessed: assessed,
    outcomeCoveragePercent: pct(assessed, u.outcomes.length),
    unassessedOutcomes: unassessed.map(({ id, code, description }) => ({ id, code, description })),
    competenciesMapped: u.competencyIds.length,
    courses: u.courseCount,
    assessments: u.assessmentCount,
    gaps,
  };
}

export type ProgrammeCoverage = {
  units: UnitCoverage[];
  totals: {
    units: number;
    unitsWithoutOutcomes: number;
    outcomes: number;
    outcomesAssessed: number;
    outcomeCoveragePercent: number | null;
    competencies: number;
    competenciesWithoutUnits: number;
    competencyCoveragePercent: number | null;
  };
  competenciesWithoutUnits: { id: string; name: string }[];
};

export function programmeCoverage(
  units: UnitFacts[],
  competencies: { id: string; name: string }[],
): ProgrammeCoverage {
  const rows = units.map(unitCoverage).sort((a, b) => a.code.localeCompare(b.code));
  const mapped = new Set(units.flatMap((u) => u.competencyIds));
  const uncovered = competencies.filter((c) => !mapped.has(c.id));
  const outcomes = rows.reduce((s, r) => s + r.outcomes, 0);
  const assessed = rows.reduce((s, r) => s + r.outcomesAssessed, 0);
  return {
    units: rows,
    totals: {
      units: rows.length,
      unitsWithoutOutcomes: rows.filter((r) => r.outcomes === 0).length,
      outcomes,
      outcomesAssessed: assessed,
      outcomeCoveragePercent: pct(assessed, outcomes),
      competencies: competencies.length,
      competenciesWithoutUnits: uncovered.length,
      competencyCoveragePercent: pct(competencies.length - uncovered.length, competencies.length),
    },
    competenciesWithoutUnits: uncovered,
  };
}

// ----- competency completion (CMP014, CMP026) ---------------------------------

export type RecordFact = {
  studentId: string;
  competencyId: string;
  level: string;
  trainerVerified: boolean;
  industryVerified: boolean;
};

/** One level per student per competency: the best one on record (old duplicate rows never double-count). */
export function bestRecords(records: RecordFact[]): RecordFact[] {
  const best = new Map<string, RecordFact>();
  for (const r of records) {
    const k = `${r.studentId}|${r.competencyId}`;
    const cur = best.get(k);
    if (!cur || levelRank(r.level) > levelRank(cur.level)) best.set(k, r);
  }
  return [...best.values()];
}

export type CompetencyCompletion = {
  competencyId: string;
  name: string;
  cohort: number;
  advanced: number;
  competent: number;
  developing: number;
  notStarted: number;
  completedPercent: number | null;
  trainerVerified: number;
  industryVerified: number;
};

/** `cohort` = the students the report is about (active students of the programme); records of others are ignored. */
export function competencyCompletion(
  competencies: { id: string; name: string }[],
  records: RecordFact[],
  cohortStudentIds: ReadonlySet<string>,
): CompetencyCompletion[] {
  const best = bestRecords(records.filter((r) => cohortStudentIds.has(r.studentId)));
  return competencies.map((c) => {
    const rs = best.filter((r) => r.competencyId === c.id);
    const count = (l: string) => rs.filter((r) => r.level === l).length;
    const done = rs.filter((r) => isAchieved(r.level));
    return {
      competencyId: c.id,
      name: c.name,
      cohort: cohortStudentIds.size,
      advanced: count("advanced"),
      competent: count("competent"),
      developing: count("developing"),
      notStarted: Math.max(0, cohortStudentIds.size - rs.length),
      completedPercent: pct(done.length, cohortStudentIds.size),
      trainerVerified: done.filter((r) => r.trainerVerified).length,
      industryVerified: done.filter((r) => r.industryVerified).length,
    };
  });
}

// ----- gaps (CMP015) ----------------------------------------------------------

export type CohortGap = {
  competencyId: string;
  name: string;
  reason: string;
  severity: "high" | "medium";
};

/** Programme-level gaps: a competency nobody teaches, or one most of the cohort has not completed. */
export function cohortGaps(
  coverage: ProgrammeCoverage,
  completion: CompetencyCompletion[],
  thresholdPercent = 50,
): CohortGap[] {
  const out: CohortGap[] = coverage.competenciesWithoutUnits.map((c) => ({
    competencyId: c.id,
    name: c.name,
    reason: "No unit is mapped to teach this competency.",
    severity: "high" as const,
  }));
  for (const c of completion) {
    if (
      c.cohort > 0 &&
      (c.completedPercent ?? 0) < thresholdPercent &&
      !out.some((g) => g.competencyId === c.competencyId)
    ) {
      out.push({
        competencyId: c.competencyId,
        name: c.name,
        reason: `Only ${c.completedPercent ?? 0}% of ${c.cohort} students have completed it (target ${thresholdPercent}%).`,
        severity: "medium",
      });
    }
  }
  return out;
}

// ----- evidence sufficiency (CMP028) -------------------------------------------

export type SufficiencyInput = {
  studentId: string;
  studentName: string;
  competencyId: string;
  competencyName: string;
  level: string;
  trainerVerified: boolean;
  industryVerified: boolean;
  acceptedEvidence: number;
  pendingEvidence: number;
};
export type SufficiencyRow = SufficiencyInput & { sufficient: boolean; shortfalls: string[] };

/**
 * A "competent"/"advanced" record is sufficient when it is trainer-verified and backed by at least `minEvidence` accepted
 * evidence items; "advanced" additionally needs industry verification or one more item. Records below competent are not
 * claims, so they are not reviewed.
 */
export function evidenceSufficiency(rows: SufficiencyInput[], minEvidence = 1): SufficiencyRow[] {
  return rows
    .filter((r) => isAchieved(r.level))
    .map((r) => {
      const shortfalls: string[] = [];
      if (!r.trainerVerified) shortfalls.push("No trainer verification.");
      if (r.acceptedEvidence < minEvidence)
        shortfalls.push(
          `${r.acceptedEvidence} accepted evidence item(s); ${minEvidence} required.`,
        );
      if (r.level === "advanced" && !r.industryVerified && r.acceptedEvidence < minEvidence + 1)
        shortfalls.push("Advanced level needs industry verification or one more evidence item.");
      if (r.pendingEvidence > 0)
        shortfalls.push(`${r.pendingEvidence} evidence item(s) still waiting for review.`);
      return {
        ...r,
        sufficient: shortfalls.filter((s) => !/waiting for review/.test(s)).length === 0,
        shortfalls,
      };
    });
}

// ----- outcome attainment (CMP033) ---------------------------------------------

export type ResponseFact = {
  studentId: string;
  outcomeId: string;
  questionMarks: number;
  marksAwarded: number | null;
  isCorrect: boolean | null;
};
export type OutcomeAttainment = {
  outcomeId: string;
  students: number;
  responses: number;
  unmarked: number;
  averagePercent: number | null;
  attainedStudents: number;
  attainedPercent: number | null;
};

/** Marks earned for a response: explicit marks, else the question's marks when auto-marked correct, else 0 when auto-marked wrong; unmarked -> null. */
export function earned(r: ResponseFact): number | null {
  if (r.marksAwarded !== null && r.marksAwarded !== undefined)
    return Math.max(0, Math.min(r.marksAwarded, r.questionMarks));
  if (r.isCorrect === true) return r.questionMarks;
  if (r.isCorrect === false) return 0;
  return null;
}

export function outcomeAttainment(
  outcomeIds: string[],
  responses: ResponseFact[],
  passPercent = 50,
): OutcomeAttainment[] {
  return outcomeIds.map((outcomeId) => {
    const rs = responses.filter((r) => r.outcomeId === outcomeId);
    const byStudent = new Map<string, { got: number; max: number }>();
    let totalGot = 0,
      totalMax = 0,
      unmarked = 0;
    for (const r of rs) {
      const e = earned(r);
      if (e === null || r.questionMarks <= 0) {
        unmarked++;
        continue;
      }
      totalGot += e;
      totalMax += r.questionMarks;
      const s = byStudent.get(r.studentId) ?? { got: 0, max: 0 };
      s.got += e;
      s.max += r.questionMarks;
      byStudent.set(r.studentId, s);
    }
    const attained = [...byStudent.values()].filter(
      (s) => s.max > 0 && (s.got / s.max) * 100 >= passPercent,
    ).length;
    return {
      outcomeId,
      students: byStudent.size,
      responses: rs.length,
      unmarked,
      averagePercent: pct(totalGot, totalMax),
      attainedStudents: attained,
      attainedPercent: pct(attained, byStudent.size),
    };
  });
}

// ----- learning outcomes (CMP003, CMP012) ---------------------------------------

export const BLOOM_LEVELS = [
  "remember",
  "understand",
  "apply",
  "analyze",
  "evaluate",
  "create",
] as const;

export function outcomeCodeProblem(
  code: string,
  siblingCodes: string[],
  selfCode?: string,
): string | null {
  const c = code.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._-]{0,19}$/.test(c))
    return "Use a short outcome code such as LO-1 (letters, digits, - . _ only).";
  if (
    siblingCodes.some(
      (s) =>
        s.trim().toUpperCase() === c &&
        s.trim().toUpperCase() !== (selfCode ?? "").trim().toUpperCase(),
    )
  )
    return `This unit already has an outcome coded ${c}.`;
  return null;
}

/** A question can only be mapped to an outcome of its own unit. */
export function questionMapProblem(
  questionUnitId: string,
  outcomeUnitId: string | null,
): string | null {
  if (outcomeUnitId !== null && questionUnitId !== outcomeUnitId)
    return "That outcome belongs to a different unit from the question.";
  return null;
}
