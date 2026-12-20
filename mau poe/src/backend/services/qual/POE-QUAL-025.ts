import { defineService, ensure } from "../../core/service";
import { appendLink, verifyChain, type ChainLink } from "../../core/chain";

export type QualityStatus =
  | "unchecked"
  | "passed"
  | "passed_with_warnings"
  | "failed"
  | "overridden";
export interface QualityDecision {
  evidenceId: string;
  status: QualityStatus;
  checkedBy: string;
  basis: string;
  overrideReason?: string;
}
export interface QualityHistoryInput {
  history: Array<ChainLink<QualityDecision>>;
  next?: QualityDecision;
}
export interface QualityHistoryOutput {
  chainValid: boolean;
  brokenAt: number | null;
  current: QualityStatus;
  entries: number;
  appended: ChainLink<QualityDecision> | null;
  flips: number;
}

/** Keeps an append-only, hash-linked history of evidence-quality decisions; earlier entries can be added to but never rewritten. */
export default defineService<QualityHistoryInput, QualityHistoryOutput>(
  {
    code: "POE-QUAL-025",
    name: "Maintain an evidence-quality decision history",
    roles: ["internal_assessor", "internal_verifier", "qa_officer", "trainer"],
  },
  ({ history, next }, ctx) => {
    const verdict = verifyChain(history);
    let appended: ChainLink<QualityDecision> | null = null;
    if (next) {
      ensure(
        verdict.valid,
        `history is corrupt (${verdict.reason}); no new decision can be appended`,
      );
      ensure(
        next.checkedBy === ctx.actor.id,
        "a decision must be recorded by the person making it",
      );
      ensure(next.basis.trim().length >= 10, "state the basis for the decision (10+ characters)");
      if (next.status === "overridden")
        ensure(
          (next.overrideReason ?? "").trim().length >= 20,
          "an override needs a reason of at least 20 characters",
        );
      if (history.length)
        ensure(
          history[history.length - 1].payload.evidenceId === next.evidenceId,
          "history belongs to a different evidence item",
        );
      appended = appendLink(history, next, ctx.now().toISOString());
    }
    const all = appended ? [...history, appended] : history;
    let flips = 0;
    for (let i = 1; i < all.length; i++)
      if (all[i].payload.status !== all[i - 1].payload.status) flips++;
    return {
      chainValid: verdict.valid,
      brokenAt: verdict.brokenAtSeq,
      current: all.length ? all[all.length - 1].payload.status : "unchecked",
      entries: all.length,
      appended,
      flips,
    };
  },
);
