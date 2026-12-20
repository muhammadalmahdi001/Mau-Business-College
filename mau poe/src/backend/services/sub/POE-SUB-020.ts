import { defineService, ensure } from "../../core/service";
import { sha256Hex } from "../../core/hash";

export interface ReviewOutcomeNotice {
  portfolioId: string;
  learnerName: string;
  outcome: "competent" | "not_yet_competent" | "returned_for_more_evidence";
  unitTitles: string[];
  feedbackSummary?: string;
  nextStepsUrl: string;
  appealDeadline?: string;
  provisional: boolean;
}
export interface NoticeOutput {
  to: string;
  subject: string;
  body: string;
  dedupeKey: string;
  includesAppealInfo: boolean;
}

/** Composes the learner notification for a review outcome: plain-language, no internal rationale, appeal rights when the outcome is adverse, clearly provisional where applicable. */
export default defineService<{ learnerId: string; notice: ReviewOutcomeNotice }, NoticeOutput>(
  {
    code: "POE-SUB-020",
    name: "Notify learners of review outcomes",
    roles: ["internal_assessor", "rpl_assessor", "programme_coordinator", "system_admin"],
  },
  ({ learnerId, notice }) => {
    ensure(notice.unitTitles.length > 0, "name at least one unit");
    ensure(/^https?:\/\/|^\//.test(notice.nextStepsUrl), "nextStepsUrl must be a link");
    const adverse = notice.outcome !== "competent";
    if (adverse)
      ensure(
        !!notice.appealDeadline || notice.outcome === "returned_for_more_evidence",
        "an adverse outcome notice must state the appeal deadline",
      );
    const headline = {
      competent: "has been assessed as competent",
      not_yet_competent: "has been assessed as not yet competent",
      returned_for_more_evidence: "needs more evidence before a decision can be made",
    }[notice.outcome];
    const lines = [
      `Dear ${notice.learnerName},`,
      "",
      `Your portfolio (${notice.portfolioId}) ${headline} for: ${notice.unitTitles.join("; ")}.`,
    ];
    if (notice.provisional)
      lines.push("This outcome is provisional until internal verification is complete.");
    if (notice.feedbackSummary)
      lines.push("", "Feedback summary: " + notice.feedbackSummary.trim());
    lines.push("", `See details and next steps: ${notice.nextStepsUrl}`);
    const includesAppealInfo = notice.outcome === "not_yet_competent";
    if (includesAppealInfo)
      lines.push(
        "",
        `If you disagree with this outcome you may appeal by ${notice.appealDeadline!.slice(0, 10)}.`,
      );
    return {
      to: learnerId,
      subject: `Portfolio ${notice.portfolioId}: ${notice.outcome === "competent" ? "outcome" : notice.outcome === "not_yet_competent" ? "outcome and next steps" : "more evidence needed"}`,
      body: lines.join("\n"),
      dedupeKey: sha256Hex(
        `${learnerId}|${notice.portfolioId}|${notice.outcome}|${notice.provisional}`,
      ).slice(0, 24),
      includesAppealInfo,
    };
  },
);
