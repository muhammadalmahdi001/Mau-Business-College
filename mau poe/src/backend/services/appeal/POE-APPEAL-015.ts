import { defineService } from "../../core/service";
import { median } from "../../core/validate";
export default defineService<
  {
    appeals: Array<{
      id: string;
      programmeId: string;
      filedAt: string;
      decidedAt?: string;
      outcome?: string;
      reviewerIndependent: boolean;
      deadlineMet: boolean;
      originalDecisionPreserved: boolean;
    }>;
  },
  {
    total: number;
    decided: number;
    byOutcome: Record<string, number>;
    medianDaysToDecision: number;
    integrityFindings: Array<{ id: string; issue: string }>;
    upholdRatePct: number;
  }
>(
  {
    code: "POE-APPEAL-015",
    name: "Generate appeal audit reports",
    roles: ["qa_officer", "auditor", "institution_admin"],
    covers: ["POE-REP-015"],
  },
  ({ appeals }) => {
    const by: Record<string, number> = {};
    const days: number[] = [];
    const iss: Array<{ id: string; issue: string }> = [];
    for (const a of appeals) {
      if (a.outcome) by[a.outcome] = (by[a.outcome] ?? 0) + 1;
      if (a.decidedAt) days.push((Date.parse(a.decidedAt) - Date.parse(a.filedAt)) / 86400000);
      if (!a.reviewerIndependent) iss.push({ id: a.id, issue: "reviewer not independent" });
      if (!a.deadlineMet) iss.push({ id: a.id, issue: "deadline not met" });
      if (!a.originalDecisionPreserved)
        iss.push({ id: a.id, issue: "original decision not preserved" });
    }
    const decided = appeals.filter((a) => a.outcome).length;
    const up = (by.upheld ?? 0) + (by.partially_upheld ?? 0);
    return {
      total: appeals.length,
      decided,
      byOutcome: by,
      medianDaysToDecision: Math.round(median(days) * 10) / 10,
      integrityFindings: iss,
      upholdRatePct: decided ? Math.round((up / decided) * 1000) / 10 : 0,
    };
  },
);
