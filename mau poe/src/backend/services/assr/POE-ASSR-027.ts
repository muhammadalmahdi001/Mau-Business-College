import { defineService, ensure } from "../../core/service";

export interface ReassignCandidate {
  id: string;
  qualificationIds: string[];
  open: number;
  capacity: number;
  conflictLearnerIds: string[];
  active: boolean;
}
export interface ReassignOutput {
  replacementId: string | null;
  ranked: Array<{ id: string; open: number }>;
  rejected: Array<{ id: string; why: string }>;
  decisionsNeedIndependentReview: boolean;
  notes: string[];
}

/** Picks a replacement assessor for a conflicted portfolio: qualified, conflict-free, with capacity; earlier decisions by the conflicted assessor are flagged for independent re-review. */
export default defineService<
  {
    portfolio: { id: string; learnerId: string; qualificationId: string };
    conflictedAssessorIds: string[];
    candidates: ReassignCandidate[];
    decisionsAlreadyMadeBy?: string[];
  },
  ReassignOutput
>(
  {
    code: "POE-ASSR-027",
    name: "Support reassignment when conflicts are identified",
    roles: ["programme_coordinator", "centre_manager", "qa_officer"],
  },
  ({ portfolio, conflictedAssessorIds, candidates, decisionsAlreadyMadeBy = [] }) => {
    ensure(conflictedAssessorIds.length > 0, "name the conflicted assessor(s)");
    const rejected: ReassignOutput["rejected"] = [];
    const ok: ReassignCandidate[] = [];
    for (const c of candidates) {
      if (conflictedAssessorIds.includes(c.id))
        rejected.push({ id: c.id, why: "is the conflicted assessor" });
      else if (!c.active) rejected.push({ id: c.id, why: "not active" });
      else if (!c.qualificationIds.includes(portfolio.qualificationId))
        rejected.push({ id: c.id, why: "not qualified for this qualification" });
      else if (c.conflictLearnerIds.includes(portfolio.learnerId))
        rejected.push({ id: c.id, why: "has a declared conflict with this learner" });
      else if (c.open >= c.capacity) rejected.push({ id: c.id, why: "at capacity" });
      else ok.push(c);
    }
    const ranked = ok
      .sort((a, b) => a.open / a.capacity - b.open / b.capacity || a.id.localeCompare(b.id))
      .map((c) => ({ id: c.id, open: c.open }));
    const needsReview = decisionsAlreadyMadeBy.some((d) => conflictedAssessorIds.includes(d));
    const notes: string[] = [];
    if (!ranked.length)
      notes.push(
        "no eligible replacement; escalate to the centre manager or use an external assessor",
      );
    if (needsReview)
      notes.push(
        "decisions already made by the conflicted assessor must be independently re-reviewed by the replacement",
      );
    return {
      replacementId: ranked[0]?.id ?? null,
      ranked,
      rejected,
      decisionsNeedIndependentReview: needsReview,
      notes,
    };
  },
);
