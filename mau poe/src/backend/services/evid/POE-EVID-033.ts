import { defineService, ensure } from "../../core/service";
import { isoOk } from "../../core/validate";

export interface InstructionVersion {
  versionId: string;
  publishedAt: string;
  sha256: string;
}
export interface ConditionsInput {
  evidence: {
    id: string;
    collectedAt: string;
    instructionVersionId?: string;
    instructionSha256?: string;
  };
  instructions: InstructionVersion[];
  requiredConditions: string[];
  recordedConditions: string[];
  deviations: Array<{ condition: string; reason: string; approvedBy?: string }>;
}
export interface ConditionsOutput {
  consistent: boolean;
  problems: string[];
  unmetConditions: string[];
  unapprovedDeviations: string[];
}

/** Ties an evidence item to the exact instruction version in force when it was produced and lists unmet or unapproved conditions. */
export default defineService<ConditionsInput, ConditionsOutput>(
  {
    code: "POE-EVID-033",
    name: "Record supporting instructions and assessment conditions",
    roles: ["internal_assessor", "trainer", "student"],
  },
  ({ evidence, instructions, requiredConditions, recordedConditions, deviations }) => {
    ensure(isoOk(evidence.collectedAt), "collectedAt must be a valid date");
    const problems: string[] = [];
    const v = instructions.find((x) => x.versionId === evidence.instructionVersionId);
    if (!evidence.instructionVersionId)
      problems.push("no instruction version is recorded for this evidence");
    else if (!v) problems.push(`instruction version ${evidence.instructionVersionId} is unknown`);
    else {
      if (Date.parse(v.publishedAt) > Date.parse(evidence.collectedAt))
        problems.push("evidence predates the instruction version it cites");
      if (evidence.instructionSha256 && evidence.instructionSha256 !== v.sha256)
        problems.push("instruction hash differs from the published version");
    }
    const recorded = new Set(recordedConditions.map((c) => c.toLowerCase()));
    const unmetConditions = requiredConditions.filter((c) => !recorded.has(c.toLowerCase()));
    const covered = new Map(deviations.map((d) => [d.condition.toLowerCase(), d]));
    const unapprovedDeviations: string[] = [];
    for (const c of unmetConditions) {
      const d = covered.get(c.toLowerCase());
      if (!d) problems.push(`condition not met and not explained: ${c}`);
      else if (!d.approvedBy || d.reason.trim().length < 10) {
        unapprovedDeviations.push(c);
        problems.push(`deviation from '${c}' needs a reason and an approver`);
      }
    }
    return { consistent: problems.length === 0, problems, unmetConditions, unapprovedDeviations };
  },
);
