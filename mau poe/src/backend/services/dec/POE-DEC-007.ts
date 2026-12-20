import { defineService } from "../../core/service";

export interface DecisionEvidenceLink {
  decisionId: string;
  criterionId: string;
  outcome: string;
  evidenceIds: string[];
}
export interface EvidenceRef {
  id: string;
  status: string;
  criterionIds: string[];
}
export interface DecisionSupportOutput {
  supported: string[];
  problems: Array<{ decisionId: string; problem: string }>;
}

/** Verifies every decision is backed by evidence that exists, is accepted, and is actually mapped to the criterion being decided. */
export default defineService<
  { decisions: DecisionEvidenceLink[]; evidence: EvidenceRef[]; competentOutcomes: string[] },
  DecisionSupportOutput
>(
  {
    code: "POE-DEC-007",
    name: "Record evidence supporting each decision",
    roles: ["internal_assessor", "rpl_assessor", "internal_verifier", "qa_officer"],
  },
  ({ decisions, evidence, competentOutcomes }) => {
    const by = new Map(evidence.map((e) => [e.id, e]));
    const problems: DecisionSupportOutput["problems"] = [];
    const supported: string[] = [];
    for (const d of decisions) {
      const before = problems.length;
      if (d.evidenceIds.length === 0)
        problems.push({ decisionId: d.decisionId, problem: "no evidence cited" });
      for (const id of d.evidenceIds) {
        const e = by.get(id);
        if (!e) {
          problems.push({ decisionId: d.decisionId, problem: `evidence ${id} does not exist` });
          continue;
        }
        if (competentOutcomes.includes(d.outcome) && e.status !== "accepted")
          problems.push({
            decisionId: d.decisionId,
            problem: `evidence ${id} is ${e.status}, not accepted`,
          });
        if (!e.criterionIds.includes(d.criterionId))
          problems.push({
            decisionId: d.decisionId,
            problem: `evidence ${id} is not mapped to criterion ${d.criterionId}`,
          });
      }
      if (problems.length === before) supported.push(d.decisionId);
    }
    return { supported, problems };
  },
);
