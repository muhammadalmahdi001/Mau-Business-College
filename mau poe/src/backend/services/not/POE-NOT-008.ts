import { defineService } from "../../core/service";
export default defineService<
  {
    verifierName: string;
    plan: { period: string; dueOn: string };
    sampledPortfolios: number;
    sampledEvidence: number;
  },
  { subject: string; body: string }
>(
  { code: "POE-NOT-008", name: "Notify verifiers of assigned sampling tasks", roles: "any" },
  ({ verifierName, plan, sampledPortfolios, sampledEvidence }) => ({
    subject: `Verification sample for ${plan.period}`,
    body: `Hello ${verifierName.split(" ")[0]}, you have ${sampledPortfolios} portfolio(s) and ${sampledEvidence} evidence item(s) to verify by ${plan.dueOn}.`,
  }),
);
