import { defineService } from "../../core/service";

export interface EvidenceDecision {
  evidenceId: string;
  decision?: "accept" | "return" | "reject";
  reason?: string;
}
export interface EvidenceReviewOutput {
  complete: boolean;
  outstanding: string[];
  counts: { accept: number; return: number; reject: number };
  problems: string[];
  stage: "in_progress" | "all_accepted" | "has_returns" | "has_rejections";
}

/** Tracks an evidence-by-evidence review: return and reject decisions need a stated reason, and the stage reflects the worst outcome. */
export default defineService<
  { evidenceIds: string[]; decisions: EvidenceDecision[] },
  EvidenceReviewOutput
>(
  {
    code: "POE-ASSR-005",
    name: "Support evidence-by-evidence review",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
  },
  ({ evidenceIds, decisions }) => {
    const problems: string[] = [];
    const byId = new Map<string, EvidenceDecision>();
    for (const d of decisions) {
      if (!evidenceIds.includes(d.evidenceId)) {
        problems.push(`${d.evidenceId}: not part of this review`);
        continue;
      }
      if (byId.has(d.evidenceId)) {
        problems.push(`${d.evidenceId}: decided more than once`);
        continue;
      }
      byId.set(d.evidenceId, d);
      if (
        (d.decision === "return" || d.decision === "reject") &&
        (d.reason ?? "").trim().length < 15
      )
        problems.push(`${d.evidenceId}: a ${d.decision} needs a reason of at least 15 characters`);
    }
    const outstanding = evidenceIds.filter((id) => !byId.get(id)?.decision);
    const counts = { accept: 0, return: 0, reject: 0 };
    byId.forEach((d) => {
      if (d.decision) counts[d.decision]++;
    });
    const stage = outstanding.length
      ? "in_progress"
      : counts.reject
        ? "has_rejections"
        : counts.return
          ? "has_returns"
          : "all_accepted";
    return {
      complete: outstanding.length === 0 && problems.length === 0,
      outstanding,
      counts,
      problems,
      stage,
    };
  },
);
