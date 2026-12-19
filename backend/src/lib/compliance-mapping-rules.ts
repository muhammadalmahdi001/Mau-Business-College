// A18 (CMP035, REG008, REG009) — which programmes/courses a regulatory requirement applies to, and where the gaps are.
export const TARGET_TYPES = ["programme", "course", "unit", "competency", "assessment"] as const; // A37 REG007 adds assessment
export type TargetType = (typeof TARGET_TYPES)[number];
export const isTargetType = (t: unknown): t is TargetType =>
  typeof t === "string" && (TARGET_TYPES as readonly string[]).includes(t);
export const MAPPING_ROLES = ["QA_OFFICER", "REGISTRAR", "PRINCIPAL", "SUPER_ADMIN"] as const;
export const mayMap = (role: string) => (MAPPING_ROLES as readonly string[]).includes(role);

export function sourceProblem(i: {
  sourceDocument?: string | null;
  sourceVersion?: string | null;
  effectiveFrom?: string | null;
}): string | null {
  const doc = (i.sourceDocument ?? "").trim(),
    ver = (i.sourceVersion ?? "").trim();
  if (!doc && !ver && !i.effectiveFrom)
    return "Give the source document, its version or the date it takes effect.";
  if (ver && !doc) return "Name the source document that this version belongs to.";
  if (doc.length > 300 || ver.length > 60) return "The source document or version is too long.";
  if (i.effectiveFrom && Number.isNaN(new Date(i.effectiveFrom).getTime()))
    return "That effective date is not valid.";
  return null;
}

/** A21 REG008: a requirement filed with an evidence link but no later versions still has evidence; only count it as missing when both are absent. */
export const effectiveEvidenceCount = (
  versionRows: number,
  evidenceDocUrl: string | null | undefined,
): number => Math.max(versionRows, evidenceDocUrl && evidenceDocUrl.trim() ? 1 : 0);

export type Gap = {
  code: "not_met" | "no_evidence" | "no_mapping" | "review_overdue" | "no_source";
  message: string;
};
export type Req = {
  id: string;
  regulator: string;
  requirement: string;
  mandatory: boolean;
  status: string;
  nextReviewDue: Date | null;
  sourceDocument: string | null;
  evidenceCount: number;
  mappingCount: number;
  openActions: number;
};

/** What is wrong with one requirement today. An empty list means nothing is outstanding. */
export function gapsFor(r: Req, now: Date): Gap[] {
  const g: Gap[] = [];
  if (r.status !== "met")
    g.push({
      code: "not_met",
      message: r.mandatory ? "A mandatory requirement is not yet met." : "Not yet met.",
    });
  if (r.evidenceCount === 0)
    g.push({ code: "no_evidence", message: "No evidence has been uploaded." });
  if (r.mappingCount === 0)
    g.push({ code: "no_mapping", message: "It is not mapped to any programme, course or unit." });
  if (r.nextReviewDue && r.nextReviewDue.getTime() < now.getTime())
    g.push({ code: "review_overdue", message: "The review date has passed." });
  if (!r.sourceDocument)
    g.push({ code: "no_source", message: "The source document is not recorded." });
  return g;
}

export function gapReport(reqs: Req[], now: Date) {
  const rows = reqs.map((r) => ({ ...r, gaps: gapsFor(r, now) }));
  const withGaps = rows.filter((r) => r.gaps.length);
  const count = (c: Gap["code"]) => rows.filter((r) => r.gaps.some((g) => g.code === c)).length;
  return {
    total: rows.length,
    withGaps: withGaps.length,
    mandatoryWithGaps: withGaps.filter((r) => r.mandatory).length,
    byGap: {
      not_met: count("not_met"),
      no_evidence: count("no_evidence"),
      no_mapping: count("no_mapping"),
      review_overdue: count("review_overdue"),
      no_source: count("no_source"),
    },
    // Worst first: mandatory, then most gaps, then those with no evidence.
    rows: withGaps.sort(
      (a, b) => Number(b.mandatory) - Number(a.mandatory) || b.gaps.length - a.gaps.length,
    ),
  };
}
