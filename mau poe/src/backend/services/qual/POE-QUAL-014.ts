import { defineService } from "../../core/service";
import type { Evidence } from "../../core/types";
export default defineService<
  { evidence: Evidence[] },
  Array<{ evidenceId: string; missing: "contribution_statement" }>
>(
  {
    code: "POE-QUAL-014",
    name: "Require contribution statements for applicable team projects",
    roles: "any",
    covers: ["POE-QUAL-013"],
  },
  ({ evidence }) =>
    evidence
      .filter(
        (e) =>
          e.individual === false &&
          (e.contributionStatement ?? "").trim().length < 50 &&
          e.status !== "withdrawn",
      )
      .map((e) => ({ evidenceId: e.id, missing: "contribution_statement" as const })),
);
