// B3 ADS-005 — pure eligibility rule engine. A rule either passes, fails, or asks a person to look (refer).
export const GRADE_POINTS: Record<string, number> = {
  A: 12,
  "A-": 11,
  "B+": 10,
  B: 9,
  "B-": 8,
  "C+": 7,
  C: 6,
  "C-": 5,
  "D+": 4,
  D: 3,
  "D-": 2,
  E: 1,
};
export const GRADES = Object.keys(GRADE_POINTS);
export const RULE_KINDS = [
  { id: "min_mean_grade", label: "Minimum mean grade" },
  { id: "min_cluster_grade", label: "Minimum grade in named subjects" },
  { id: "min_age", label: "Minimum age" },
  { id: "prior_qualification", label: "Prior qualification level" },
  { id: "intake_window", label: "Application window" },
] as const;
export type RuleKind = (typeof RULE_KINDS)[number]["id"];
export type Severity = "fail" | "refer";

export type Rule = {
  id: string;
  kind: RuleKind;
  label: string;
  config: Record<string, unknown>;
  severity: Severity;
};
export type Facts = {
  dateOfBirth: Date | null;
  priorQualificationLevel: number | null;
  subjectGrades: Record<string, string>;
};
export type Context = { facts: Facts | null; appliedAt: Date; now: Date };
export type Reason = {
  ruleId: string;
  label: string;
  result: "pass" | "fail" | "refer";
  text: string;
};
export type Outcome = "pass" | "fail" | "refer";

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

export const gradePoint = (g: string): number | null =>
  GRADE_POINTS[g.trim().toUpperCase()] ?? null;
export const pointsToGrade = (p: number): string =>
  Object.entries(GRADE_POINTS).sort((a, b) => Math.abs(a[1] - p) - Math.abs(b[1] - p))[0][0];

export function ageOn(dob: Date, on: Date): number {
  let age = on.getUTCFullYear() - dob.getUTCFullYear();
  const m = on.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && on.getUTCDate() < dob.getUTCDate())) age -= 1;
  return age;
}

export function meanPoints(grades: Record<string, string>): number | null {
  const pts = Object.values(grades)
    .map(gradePoint)
    .filter((p): p is number => p !== null);
  return pts.length ? pts.reduce((a, b) => a + b, 0) / pts.length : null;
}

const missing = (r: Rule, what: string): Reason => ({
  ruleId: r.id,
  label: r.label,
  result: "refer",
  text: `${what} has not been recorded yet, so a person must check this.`,
});
const verdict = (r: Rule, ok: boolean, pass: string, bad: string): Reason => ({
  ruleId: r.id,
  label: r.label,
  result: ok ? "pass" : r.severity,
  text: ok ? pass : bad,
});

export function evaluateRule(r: Rule, c: Context): Reason {
  switch (r.kind) {
    case "min_mean_grade": {
      const need = num(r.config.minPoints);
      if (need === null) return missing(r, "The required mean grade");
      const mean = c.facts ? meanPoints(c.facts.subjectGrades) : null;
      if (mean === null) return missing(r, "The subject grades");
      return verdict(
        r,
        mean >= need,
        `Mean grade ${pointsToGrade(mean)} meets the minimum ${pointsToGrade(need)}.`,
        `Mean grade ${pointsToGrade(mean)} is below the minimum ${pointsToGrade(need)}.`,
      );
    }
    case "min_cluster_grade": {
      const subjects = list(r.config.subjects);
      const min = gradePoint(str(r.config.minGrade));
      if (!subjects.length || min === null) return missing(r, "The subjects for this rule");
      const grades = c.facts?.subjectGrades ?? {};
      const absent = subjects.filter((s) => gradePoint(grades[s] ?? "") === null);
      if (absent.length) return missing(r, `The grade for ${absent.join(", ")}`);
      const low = subjects.filter((s) => (gradePoint(grades[s]) as number) < min);
      return verdict(
        r,
        low.length === 0,
        `${subjects.join(", ")} all meet ${str(r.config.minGrade)}.`,
        `${low.map((s) => `${s} (${grades[s]})`).join(", ")} below the minimum ${str(r.config.minGrade)}.`,
      );
    }
    case "min_age": {
      const years = num(r.config.years);
      if (years === null) return missing(r, "The minimum age");
      if (!c.facts?.dateOfBirth) return missing(r, "The date of birth");
      const age = ageOn(c.facts.dateOfBirth, c.now);
      return verdict(
        r,
        age >= years,
        `Age ${age} meets the minimum of ${years}.`,
        `Age ${age} is below the minimum of ${years}.`,
      );
    }
    case "prior_qualification": {
      const level = num(r.config.minLevel);
      if (level === null) return missing(r, "The required qualification level");
      if (c.facts?.priorQualificationLevel == null)
        return missing(r, "The prior qualification level");
      return verdict(
        r,
        c.facts.priorQualificationLevel >= level,
        `Prior qualification at level ${c.facts.priorQualificationLevel} meets level ${level}.`,
        `Prior qualification at level ${c.facts.priorQualificationLevel} is below the required level ${level}.`,
      );
    }
    case "intake_window": {
      const opens = str(r.config.opensOn) ? new Date(str(r.config.opensOn)) : null;
      const closes = str(r.config.closesOn) ? new Date(str(r.config.closesOn)) : null;
      if (!opens && !closes) return missing(r, "The application window");
      const ok =
        (!opens || c.appliedAt >= opens) &&
        (!closes || c.appliedAt <= new Date(closes.getTime() + 86_399_000));
      return verdict(
        r,
        ok,
        "Applied inside the application window.",
        "Applied outside the application window.",
      );
    }
  }
}

export function evaluateAll(rules: Rule[], c: Context): { outcome: Outcome; reasons: Reason[] } {
  const reasons = rules.map((r) => evaluateRule(r, c));
  const outcome: Outcome = reasons.some((r) => r.result === "fail")
    ? "fail"
    : reasons.some((r) => r.result === "refer")
      ? "refer"
      : "pass";
  return { outcome, reasons };
}

export function ruleProblem(
  kind: string,
  severity: string,
  label: string,
  config: Record<string, unknown>,
): string | null {
  if (!RULE_KINDS.some((k) => k.id === kind)) return "Choose the kind of rule.";
  if (severity !== "fail" && severity !== "refer")
    return "Choose what happens when the rule is not met.";
  if (label.trim().length < 3) return "Give the rule a short name.";
  if (
    kind === "min_mean_grade" &&
    (num(config.minPoints) === null ||
      (num(config.minPoints) as number) < 1 ||
      (num(config.minPoints) as number) > 12)
  )
    return "Choose the lowest acceptable mean grade.";
  if (
    kind === "min_cluster_grade" &&
    (list(config.subjects).length === 0 || gradePoint(str(config.minGrade)) === null)
  )
    return "Name at least one subject and the lowest acceptable grade.";
  if (
    kind === "min_age" &&
    (num(config.years) === null ||
      (num(config.years) as number) < 14 ||
      (num(config.years) as number) > 60)
  )
    return "Minimum age must be between 14 and 60.";
  if (
    kind === "prior_qualification" &&
    (num(config.minLevel) === null ||
      (num(config.minLevel) as number) < 1 ||
      (num(config.minLevel) as number) > 10)
  )
    return "Required level must be between 1 and 10.";
  if (kind === "intake_window") {
    const o = str(config.opensOn);
    const c = str(config.closesOn);
    if (!o && !c) return "Give an opening date, a closing date, or both.";
    if (o && c && new Date(o) > new Date(c)) return "The window closes before it opens.";
  }
  return null;
}

export function factsProblem(
  f: {
    dateOfBirth?: string | null;
    priorQualificationLevel?: number | null;
    subjectGrades: Record<string, string>;
  },
  now = new Date(),
): string | null {
  for (const [s, g] of Object.entries(f.subjectGrades))
    if (gradePoint(g) === null)
      return `"${g}" is not a grade for ${s}. Use A to E, with plus or minus.`;
  if (f.dateOfBirth) {
    const d = new Date(f.dateOfBirth);
    if (Number.isNaN(d.getTime()) || d > now) return "Enter a real date of birth.";
  }
  if (
    f.priorQualificationLevel != null &&
    (f.priorQualificationLevel < 1 || f.priorQualificationLevel > 10)
  )
    return "Qualification level must be between 1 and 10.";
  return null;
}

export const OUTCOME_TEXT: Record<Outcome, string> = {
  pass: "Meets the entry requirements",
  fail: "Does not meet the entry requirements",
  refer: "Needs a person to decide",
};

/** Words an applicant can safely read once staff release the result. Never exposes rule internals. */
export function applicantWording(outcome: Outcome, note: string | null): string {
  const base =
    outcome === "pass"
      ? "Based on the information we hold, you meet the entry requirements for this programme."
      : outcome === "fail"
        ? "Based on the information we hold, you do not currently meet all the entry requirements for this programme."
        : "Your application needs a closer look from our admissions team before we can confirm the entry requirements.";
  return note?.trim() ? `${base} ${note.trim()}` : base;
}
