import { defineService, ensure } from "../../core/service";

export interface GroundFinding {
  ground: string;
  finding: "upheld" | "partly_upheld" | "not_upheld";
  reasoning: string;
  evidenceRefs: string[];
}
export interface FindingsOutput {
  complete: boolean;
  problems: string[];
  overall: "upheld" | "partly_upheld" | "not_upheld" | "incomplete";
  groundsUnaddressed: string[];
}

/** Records an appeal investigation: every ground raised must be addressed with reasoning and cited records, and the overall finding follows from the parts. */
export default defineService<
  {
    groundsRaised: string[];
    findings: GroundFinding[];
    investigatorId: string;
    originalAssessorId: string;
  },
  FindingsOutput
>(
  {
    code: "POE-APPEAL-008",
    name: "Record investigation findings",
    roles: ["qa_officer", "programme_coordinator", "internal_verifier", "external_verifier"],
  },
  ({ groundsRaised, findings, investigatorId, originalAssessorId }, ctx) => {
    ensure(ctx.actor.id === investigatorId, "findings are recorded by the investigator");
    ensure(
      investigatorId !== originalAssessorId,
      "the original assessor cannot investigate their own decision",
    );
    const problems: string[] = [];
    const addressed = new Set<string>();
    for (const f of findings) {
      if (!groundsRaised.includes(f.ground))
        problems.push(`'${f.ground}' was not raised by the learner`);
      if (addressed.has(f.ground)) problems.push(`'${f.ground}' is addressed twice`);
      addressed.add(f.ground);
      if (f.reasoning.trim().length < 40)
        problems.push(`'${f.ground}': reasoning needs at least 40 characters`);
      if (f.evidenceRefs.length === 0) problems.push(`'${f.ground}': cite the records examined`);
    }
    const groundsUnaddressed = groundsRaised.filter((g) => !addressed.has(g));
    if (groundsUnaddressed.length)
      problems.push(`grounds not addressed: ${groundsUnaddressed.join(", ")}`);
    const overall = groundsUnaddressed.length
      ? "incomplete"
      : findings.every((f) => f.finding === "not_upheld")
        ? "not_upheld"
        : findings.every((f) => f.finding === "upheld")
          ? "upheld"
          : "partly_upheld";
    return { complete: problems.length === 0, problems, overall, groundsUnaddressed };
  },
);
