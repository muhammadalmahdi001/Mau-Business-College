import { defineService } from "../../core/service";
export default defineService<
  {
    learnerFirstName: string;
    status: "recommended" | "final" | "corrected";
    unitCode: string;
    outcomeLabel: string;
  },
  { subject: string; body: string; officialResult: boolean }
>(
  { code: "POE-NOT-005", name: "Notify learners of review decisions", roles: "any" },
  ({ learnerFirstName, status, unitCode, outcomeLabel }) => {
    const official = status !== "recommended";
    return {
      subject: official
        ? `Assessment decision recorded for ${unitCode}`
        : `Assessor feedback available for ${unitCode}`,
      body: official
        ? `Hello ${learnerFirstName}, a decision has been recorded for ${unitCode}: ${outcomeLabel}. You may ask for feedback or use the appeals process.`
        : `Hello ${learnerFirstName}, your assessor has shared a provisional view for ${unitCode}. This is NOT an official result; the final decision is still to be confirmed.`,
      officialResult: official,
    };
  },
);
