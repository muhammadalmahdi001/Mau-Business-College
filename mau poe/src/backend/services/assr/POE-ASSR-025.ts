import { defineService, ensure } from "../../core/service";
import { appendLink, verifyChain, type ChainLink } from "../../core/chain";

export interface DecisionEntry {
  portfolioId: string;
  criterionId: string;
  outcome: string;
  decidedBy: string;
  rationale: string;
  kind: "initial" | "revision";
  reason?: string;
}
export interface DecisionHistoryOutput {
  chainValid: boolean;
  current: DecisionEntry | null;
  revisions: number;
  changedBySamePerson: boolean;
  appended: ChainLink<DecisionEntry> | null;
  timeline: Array<{ seq: number; at: string; outcome: string; by: string; kind: string }>;
}

/** Preserves every assessor decision for a criterion in a tamper-evident chain; a revision must change the outcome and say why. */
export default defineService<
  { history: Array<ChainLink<DecisionEntry>>; next?: DecisionEntry },
  DecisionHistoryOutput
>(
  {
    code: "POE-ASSR-025",
    name: "Preserve assessor decision history",
    roles: [
      "internal_assessor",
      "rpl_assessor",
      "external_assessor",
      "internal_verifier",
      "qa_officer",
    ],
  },
  ({ history, next }, ctx) => {
    const verdict = verifyChain(history);
    let appended: ChainLink<DecisionEntry> | null = null;
    if (next) {
      ensure(verdict.valid, `history is corrupt (${verdict.reason}); nothing can be appended`);
      ensure(next.decidedBy === ctx.actor.id, "a decision is recorded by the person who made it");
      ensure(
        next.rationale.trim().length >= 15,
        "a rationale of at least 15 characters is required",
      );
      const last = history[history.length - 1];
      if (!last) ensure(next.kind === "initial", "the first entry must be the initial decision");
      else {
        ensure(
          next.kind === "revision",
          "a decision already exists; further entries must be revisions",
        );
        ensure(
          last.payload.portfolioId === next.portfolioId &&
            last.payload.criterionId === next.criterionId,
          "history belongs to a different criterion",
        );
        ensure(last.payload.outcome !== next.outcome, "a revision must change the outcome");
        ensure(
          (next.reason ?? "").trim().length >= 20,
          "a revision needs a reason of at least 20 characters",
        );
      }
      appended = appendLink(history, next, ctx.now().toISOString());
    }
    const all = appended ? [...history, appended] : history;
    const last = all[all.length - 1];
    return {
      chainValid: verdict.valid,
      current: last ? last.payload : null,
      revisions: all.filter((l) => l.payload.kind === "revision").length,
      changedBySamePerson:
        all.length > 1 &&
        all.some(
          (l) => l.payload.kind === "revision" && l.payload.decidedBy === all[0].payload.decidedBy,
        ),
      appended,
      timeline: all.map((l) => ({
        seq: l.seq,
        at: l.at,
        outcome: l.payload.outcome,
        by: l.payload.decidedBy,
        kind: l.payload.kind,
      })),
    };
  },
);
