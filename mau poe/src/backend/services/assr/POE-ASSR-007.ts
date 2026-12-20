import { defineService } from "../../core/service";

export interface CriterionJudgement {
  criterionId: string;
  judgement: "met" | "not_met" | "insufficient_evidence";
  evidenceIds: string[];
  rationale?: string;
}
export interface CriterionReviewOutput {
  problems: string[];
  unjudged: string[];
  unitRecommendation: "all_criteria_met" | "not_all_criteria_met" | "incomplete";
  met: number;
  notMet: number;
  insufficient: number;
}

/** Criterion-by-criterion judgement: 'met' must rest on accepted evidence that exists; every required criterion needs a judgement. */
export default defineService<
  {
    criteria: Array<{ id: string; required: boolean }>;
    judgements: CriterionJudgement[];
    evidenceStatus: Record<string, string>;
  },
  CriterionReviewOutput
>(
  {
    code: "POE-ASSR-007",
    name: "Support criterion-by-criterion review",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
  },
  ({ criteria, judgements, evidenceStatus }) => {
    const problems: string[] = [];
    const ids = new Set(criteria.map((c) => c.id));
    const seen = new Set<string>();
    for (const j of judgements) {
      if (!ids.has(j.criterionId)) {
        problems.push(`${j.criterionId}: not a criterion of this unit`);
        continue;
      }
      if (seen.has(j.criterionId)) problems.push(`${j.criterionId}: judged twice`);
      seen.add(j.criterionId);
      if (j.judgement === "met") {
        const accepted = j.evidenceIds.filter((e) => evidenceStatus[e] === "accepted");
        if (accepted.length === 0)
          problems.push(`${j.criterionId}: 'met' needs at least one accepted evidence item`);
        const unknown = j.evidenceIds.filter((e) => !(e in evidenceStatus));
        if (unknown.length)
          problems.push(`${j.criterionId}: cites unknown evidence ${unknown.join(", ")}`);
      } else if ((j.rationale ?? "").trim().length < 20)
        problems.push(
          `${j.criterionId}: explain the '${j.judgement.replace("_", " ")}' judgement (20+ characters)`,
        );
    }
    const unjudged = criteria.filter((c) => c.required && !seen.has(c.id)).map((c) => c.id);
    const tally = (k: string) =>
      judgements.filter((j) => ids.has(j.criterionId) && j.judgement === k).length;
    const met = tally("met"),
      notMet = tally("not_met"),
      insufficient = tally("insufficient_evidence");
    const unitRecommendation = unjudged.length
      ? "incomplete"
      : notMet + insufficient > 0
        ? "not_all_criteria_met"
        : problems.length
          ? "incomplete"
          : "all_criteria_met";
    return { problems, unjudged, unitRecommendation, met, notMet, insufficient };
  },
);
