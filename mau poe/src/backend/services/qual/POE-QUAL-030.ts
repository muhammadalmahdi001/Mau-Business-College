import { defineService, forbidden } from "../../core/service";
/** Guard: automated flags/scores may inform a human but can never be the decision-maker for competence. */
export default defineService<
  {
    decidedBy: string;
    decidedByKind: "human" | "system" | "ai";
    basedOnAutomatedFlagOnly: boolean;
    outcome: string;
  },
  { permitted: true }
>(
  {
    code: "POE-QUAL-030",
    name: "Ensure automated flags never independently determine competence",
    roles: "any",
  },
  (i) => {
    if (i.decidedByKind !== "human")
      throw forbidden("competence decisions must be made by an authorised human assessor");
    if (i.basedOnAutomatedFlagOnly)
      throw forbidden(
        "a decision cannot rest solely on an automated flag; record assessor reasoning",
      );
    return { permitted: true };
  },
);
