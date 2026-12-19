// A20 (SIM027) — Virtual Lab data reconciliation: compares what the portal should hold with what it does hold for one
// unit and lists every mismatch with the action that fixes it. Pure; the database side is reconcile-service.ts.

export type ReconEnrolment = { id: string; studentId: string };
export type ReconResult = {
  id: string;
  studentId: string;
  status: string;
  postedAt: Date | null;
  decidedAt: Date;
  submissionScore: number | null;
};
export type ReconInput = {
  unitId: string;
  hasGradebookMapping: boolean;
  now: Date;
  enrolments: ReconEnrolment[]; // in-progress enrolments in the unit
  sentEnrolmentIds: Set<string>; // enrolments with a SENT enrollment.created event
  results: ReconResult[];
  activityStudentIds: string[]; // students with lab activity in the unit (distinct)
  staleAfterDays?: number;
};

export type DiscrepancyKind =
  | "enrolment_not_sent"
  | "approved_not_posted"
  | "reversed_still_scored"
  | "activity_without_enrolment"
  | "stale_pending_approval";
export type Discrepancy = {
  kind: DiscrepancyKind;
  severity: "high" | "medium" | "low";
  entityId: string;
  studentId: string;
  detail: string;
  fix: string;
};

export const FIX_TEXT: Record<DiscrepancyKind, string> = {
  enrolment_not_sent: "Run a unit resync (POST /api/integration/v1/units/:unitId/resync).",
  approved_not_posted:
    "Create the unit's gradebook mapping, then run a unit resync, which posts approved results.",
  reversed_still_scored: "Re-run the reversal for this result so its posted score is zeroed.",
  activity_without_enrolment:
    "Check the student's enrolment in this unit; the Lab is reporting work for someone the portal does not list as enrolled.",
  stale_pending_approval: "The trainer should approve or reject this result.",
};

export function reconcileUnit(i: ReconInput): {
  discrepancies: Discrepancy[];
  counts: Record<DiscrepancyKind, number>;
  total: number;
} {
  const out: Discrepancy[] = [];
  const add = (
    kind: DiscrepancyKind,
    severity: Discrepancy["severity"],
    entityId: string,
    studentId: string,
    detail: string,
  ) => out.push({ kind, severity, entityId, studentId, detail, fix: FIX_TEXT[kind] });

  for (const e of i.enrolments)
    if (!i.sentEnrolmentIds.has(e.id))
      add(
        "enrolment_not_sent",
        "medium",
        e.id,
        e.studentId,
        "The Lab was never told about this enrolment.",
      );

  for (const r of i.results) {
    if (r.status === "APPROVED" && !r.postedAt)
      add(
        "approved_not_posted",
        "high",
        r.id,
        r.studentId,
        i.hasGradebookMapping
          ? "Approved but its grade was not posted."
          : "Approved, but the unit has no gradebook mapping yet.",
      );
    if (r.status === "REVERSED" && r.submissionScore !== null && r.submissionScore !== 0)
      add(
        "reversed_still_scored",
        "high",
        r.id,
        r.studentId,
        `Reversed, but the posted score is still ${r.submissionScore}.`,
      );
    if (r.status === "PENDING_APPROVAL") {
      const days = Math.floor((i.now.getTime() - r.decidedAt.getTime()) / 86_400_000);
      if (days >= (i.staleAfterDays ?? 14))
        add(
          "stale_pending_approval",
          "low",
          r.id,
          r.studentId,
          `Waiting for approval for ${days} days.`,
        );
    }
  }

  const enrolled = new Set(i.enrolments.map((e) => e.studentId));
  const withResult = new Set(i.results.map((r) => r.studentId)); // completed students may no longer be in_progress
  for (const s of i.activityStudentIds)
    if (!enrolled.has(s) && !withResult.has(s))
      add(
        "activity_without_enrolment",
        "medium",
        s,
        s,
        "Lab activity exists but the student has no in-progress enrolment in this unit.",
      );

  const order = { high: 0, medium: 1, low: 2 } as const;
  out.sort((a, b) => order[a.severity] - order[b.severity] || a.kind.localeCompare(b.kind));
  const counts = {
    enrolment_not_sent: 0,
    approved_not_posted: 0,
    reversed_still_scored: 0,
    activity_without_enrolment: 0,
    stale_pending_approval: 0,
  } as Record<DiscrepancyKind, number>;
  for (const d of out) counts[d.kind]++;
  return { discrepancies: out, counts, total: out.length };
}
