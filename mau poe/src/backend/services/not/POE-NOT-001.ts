import { defineService } from "../../core/service";
export default defineService<
  {
    portfolio: {
      id: string;
      learnerName: string;
      programmeTitle: string;
      dueOn?: string;
      unitCount: number;
    };
    recipientIsLearner: boolean;
  },
  { subject: string; body: string; dedupeKey: string; containsSensitive: false }
>(
  { code: "POE-NOT-001", name: "Notify learners when a portfolio is created", roles: "any" },
  ({ portfolio: p }) => ({
    subject: `Your portfolio for ${p.programmeTitle} is ready`,
    body: `Hello ${p.learnerName.split(" ")[0]}, your portfolio has been created with ${p.unitCount} unit(s).${p.dueOn ? ` Target completion: ${p.dueOn}.` : ""} Open the portfolio area to begin adding evidence.`,
    dedupeKey: `portfolio-created:${p.id}`,
    containsSensitive: false as const,
  }),
);
