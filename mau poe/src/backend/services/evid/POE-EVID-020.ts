import { defineService, ensure } from "../../core/service";
import { canonicalJson, sha256Hex } from "../../core/hash";

export interface SimulationInput {
  output: {
    simulatorId: string;
    toolVersion: string;
    seed?: string | number;
    parameters: Record<string, unknown>;
    resultSha256: string;
    ranAt: string;
    learnerId: string;
  };
  approvedTools: Array<{ simulatorId: string; versions: string[] }>;
  rerunResultSha256?: string;
  criteriaNeedingRealWork?: string[];
  criteriaClaimed: string[];
}
export interface SimulationOutput {
  acceptable: boolean;
  problems: string[];
  reproducible: "yes" | "no" | "not_tested";
  parametersHash: string;
  simulated: true;
  soleEvidenceFor: string[];
  needsRealWorkFor: string[];
}

/** Accepts approved simulator output as evidence; states whether it was reproduced and never lets it stand alone where real work is required. */
export default defineService<SimulationInput, SimulationOutput>(
  {
    code: "POE-EVID-020",
    name: "Capture approved simulation outputs",
    roles: ["trainer", "internal_assessor", "programme_coordinator"],
  },
  ({ output, approvedTools, rerunResultSha256, criteriaNeedingRealWork = [], criteriaClaimed }) => {
    ensure(/^[a-f0-9]{64}$/.test(output.resultSha256), "result hash must be a SHA-256 value");
    const problems: string[] = [];
    const tool = approvedTools.find((t) => t.simulatorId === output.simulatorId);
    if (!tool) problems.push(`simulator '${output.simulatorId}' is not approved`);
    else if (!tool.versions.includes(output.toolVersion))
      problems.push(`version ${output.toolVersion} of '${output.simulatorId}' is not approved`);
    if (output.seed === undefined)
      problems.push("no random seed recorded; the run cannot be repeated");
    const parametersHash = sha256Hex(
      canonicalJson({
        simulator: output.simulatorId,
        version: output.toolVersion,
        seed: output.seed ?? null,
        parameters: output.parameters,
      }),
    );
    const reproducible =
      rerunResultSha256 === undefined
        ? "not_tested"
        : rerunResultSha256 === output.resultSha256
          ? "yes"
          : "no";
    if (reproducible === "no")
      problems.push("a re-run with the same inputs gave a different result");
    const needsRealWorkFor = criteriaClaimed.filter((c) => criteriaNeedingRealWork.includes(c));
    return {
      acceptable: problems.length === 0,
      problems,
      reproducible,
      parametersHash,
      simulated: true,
      soleEvidenceFor: criteriaClaimed.filter((c) => !criteriaNeedingRealWork.includes(c)),
      needsRealWorkFor,
    };
  },
);
