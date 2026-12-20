import { defineService } from "../../core/service";

export type WorkApprovalStep =
  | "employer_document"
  | "supervisor_confirmation"
  | "assessor_acceptance"
  | "verifier_sample";
export interface ApprovalEvent {
  step: WorkApprovalStep;
  byId: string;
  byRole: string;
  at: string;
  evidenceSha256: string;
}
export interface WorkProvenanceOutput {
  complete: boolean;
  problems: string[];
  missingSteps: WorkApprovalStep[];
  hashStable: boolean;
  independent: boolean;
}

const ORDER: WorkApprovalStep[] = [
  "employer_document",
  "supervisor_confirmation",
  "assessor_acceptance",
  "verifier_sample",
];

/** Verifies a piece of workplace evidence passed the required approvals in order, by different people, always on the same unchanged file. */
export default defineService<
  { events: ApprovalEvent[]; requiredSteps: WorkApprovalStep[]; learnerId: string },
  WorkProvenanceOutput
>(
  {
    code: "POE-WORK-020",
    name: "Preserve workplace evidence provenance and approvals",
    roles: ["internal_verifier", "qa_officer", "auditor", "internal_assessor"],
  },
  ({ events, requiredSteps, learnerId }) => {
    const problems: string[] = [];
    const sorted = [...events].sort((a, b) => a.at.localeCompare(b.at));
    const missingSteps = requiredSteps.filter((s) => !events.some((e) => e.step === s));
    missingSteps.forEach((s) => problems.push(`missing step: ${s}`));
    const idx = sorted.map((e) => ORDER.indexOf(e.step));
    idx.forEach((v, i) => {
      if (i > 0 && v < idx[i - 1])
        problems.push(
          `${sorted[i].step} happened after ${sorted[i - 1].step} but should come before it`,
        );
    });
    const hashStable = new Set(events.map((e) => e.evidenceSha256)).size <= 1;
    if (!hashStable) problems.push("the file changed between approval steps");
    const people = events.filter((e) => e.step !== "employer_document").map((e) => e.byId);
    const independent =
      !events.some((e) => e.step !== "employer_document" && e.byId === learnerId) &&
      new Set(
        events
          .filter((e) => e.step === "assessor_acceptance" || e.step === "verifier_sample")
          .map((e) => e.byId),
      ).size ===
        events.filter((e) => e.step === "assessor_acceptance" || e.step === "verifier_sample")
          .length;
    if (people.includes(learnerId))
      problems.push("the learner cannot approve their own workplace evidence");
    else if (!independent) problems.push("the assessor and verifier must be different people");
    return { complete: problems.length === 0, problems, missingSteps, hashStable, independent };
  },
);
