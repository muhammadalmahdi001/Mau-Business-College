import { defineService, forbidden } from "../../core/service";
export default defineService<
  {
    rplOutcome: string;
    units: Array<{
      unitCode: string;
      externalAssessmentRequired: boolean;
      externalAssessmentDone: boolean;
    }>;
  },
  { pendingExternal: string[]; mayRecordFinalOutcome: boolean }
>(
  {
    code: "POE-RPL-017",
    name: "Prevent RPL outcomes from bypassing required external assessment",
    roles: "any",
  },
  ({ units }) => {
    const pending = units
      .filter((u) => u.externalAssessmentRequired && !u.externalAssessmentDone)
      .map((u) => u.unitCode);
    return { pendingExternal: pending, mayRecordFinalOutcome: pending.length === 0 };
  },
);
