// A25 (REG001 / REG025) — the regulatory requirements register: what may be saved, and the status counts the dashboard shows. Pure.
export const REQUIREMENT_STATUSES = ["pending", "in_progress", "met", "expired"] as const;
export const REQUIREMENT_CATEGORIES = [
  "general",
  "odel",
  "facility",
  "ict",
  "learner_support",
  "assessment",
  "course_material",
] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];

export type RequirementInput = {
  regulator?: string;
  requirement?: string;
  category?: string;
  status?: string;
  mandatory?: boolean;
  nextReviewDue?: string | null;
  sourceDocument?: string | null;
  sourceVersion?: string | null;
  effectiveFrom?: string | null;
  evidenceDocUrl?: string | null;
};

/** Returns the first problem in plain words, or null. `partial` = a PATCH: only the fields present are checked. */
export function requirementProblem(i: RequirementInput, partial = false): string | null {
  const has = (k: keyof RequirementInput) => i[k] !== undefined;
  if (!partial || has("regulator")) {
    const r = (i.regulator ?? "").trim();
    if (r.length < 2 || r.length > 60)
      return "Name the regulator (2-60 characters), for example TVETA or ODPC.";
  }
  if (!partial || has("requirement")) {
    const r = (i.requirement ?? "").trim();
    if (r.length < 5 || r.length > 600) return "Describe the requirement in 5-600 characters.";
  }
  if (has("category") && !(REQUIREMENT_CATEGORIES as readonly string[]).includes(i.category!))
    return `Category must be one of: ${REQUIREMENT_CATEGORIES.join(", ")}.`;
  if (has("status") && !(REQUIREMENT_STATUSES as readonly string[]).includes(i.status!))
    return `Status must be one of: ${REQUIREMENT_STATUSES.join(", ")}.`;
  for (const k of ["nextReviewDue", "effectiveFrom"] as const)
    if (i[k] && Number.isNaN(Date.parse(i[k]!)))
      return `${k === "nextReviewDue" ? "Next review date" : "Effective date"} is not a valid date.`;
  if (has("sourceDocument") && (i.sourceDocument ?? "").length > 200)
    return "Source document is too long (200 characters at most).";
  if (has("sourceVersion") && (i.sourceVersion ?? "").length > 40)
    return "Source version is too long (40 characters at most).";
  if (i.evidenceDocUrl && !/^https?:\/\/\S+$/i.test(i.evidenceDocUrl))
    return "Evidence link must start with http:// or https://.";
  return null;
}

/** Which of the editable fields actually changed: the audit trail records only these, before and after. */
export function changedFields<T extends Record<string, unknown>>(
  before: T,
  patch: Partial<T>,
): Record<string, { from: unknown; to: unknown }> {
  const out: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    const a = before[k] instanceof Date ? (before[k] as Date).toISOString() : (before[k] ?? null);
    const b = v instanceof Date ? v.toISOString() : (v ?? null);
    if (a !== b) out[k] = { from: a, to: b };
  }
  return out;
}

export type CountRow = {
  regulator: string;
  status: string;
  mandatory: boolean;
  nextReviewDue: Date | null;
  evidenceDocUrl: string | null;
};
export type StatusCounts = {
  total: number;
  byStatus: Record<RequirementStatus, number>;
  overdueReview: number;
  reviewDueSoon: number;
  mandatoryNotMet: number;
  noEvidence: number;
  percentMet: number;
  byRegulator: { regulator: string; total: number; met: number; percentMet: number }[];
};
/** One pass over the register. An "expired" or unknown status is counted as given; overdue = review date passed and the requirement is not expired already. */
export function statusCounts(rows: readonly CountRow[], now: Date, soonDays = 30): StatusCounts {
  const byStatus: Record<RequirementStatus, number> = {
    pending: 0,
    in_progress: 0,
    met: 0,
    expired: 0,
  };
  const soon = now.getTime() + soonDays * 86_400_000;
  const reg = new Map<string, { total: number; met: number }>();
  let overdue = 0,
    dueSoon = 0,
    mandatoryNotMet = 0,
    noEvidence = 0;
  for (const r of rows) {
    if ((REQUIREMENT_STATUSES as readonly string[]).includes(r.status))
      byStatus[r.status as RequirementStatus]++;
    if (r.nextReviewDue && r.status !== "expired") {
      const t = r.nextReviewDue.getTime();
      if (t < now.getTime()) overdue++;
      else if (t <= soon) dueSoon++;
    }
    if (r.mandatory && r.status !== "met") mandatoryNotMet++;
    if (!r.evidenceDocUrl) noEvidence++;
    const g = reg.get(r.regulator) ?? { total: 0, met: 0 };
    g.total++;
    if (r.status === "met") g.met++;
    reg.set(r.regulator, g);
  }
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
  return {
    total: rows.length,
    byStatus,
    overdueReview: overdue,
    reviewDueSoon: dueSoon,
    mandatoryNotMet,
    noEvidence,
    percentMet: pct(byStatus.met, rows.length),
    byRegulator: [...reg.entries()]
      .map(([regulator, g]) => ({
        regulator,
        total: g.total,
        met: g.met,
        percentMet: pct(g.met, g.total),
      }))
      .sort((a, b) => a.regulator.localeCompare(b.regulator)),
  };
}
