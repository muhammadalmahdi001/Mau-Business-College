import { defineService } from "../../core/service";
/** External verification preparation: a checklist built from the real state of the sample - decisions made, internal verification done, evidence retrievable, authenticity statements present, open actions closed - listing each blocker with the portfolio it blocks. */
export default defineService<
  {
    sample: Array<{
      portfolioId: string;
      learnerId: string;
      decisionRecorded: boolean;
      decisionOutcome?: string;
      internallyVerified: boolean;
      evidenceCount: number;
      evidenceUnreadable: number;
      authenticityStatementSigned: boolean;
      openCorrectiveActions: number;
      unresolvedAppeal: boolean;
    }>;
    visitDate: string;
    minEvidence?: number;
  },
  {
    ready: boolean;
    checklist: Array<{ portfolioId: string; ready: boolean; blockers: string[] }>;
    readyCount: number;
    daysToVisit?: number;
    blockerSummary: Record<string, number>;
  }
>(
  {
    code: "POE-CDACC-016",
    name: "Support external verification preparation",
    roles: ["qa_officer", "programme_coordinator", "internal_verifier"],
  },
  ({ sample, visitDate, minEvidence = 1 }, ctx) => {
    const summary: Record<string, number> = {};
    const bump = (k: string) => {
      summary[k] = (summary[k] ?? 0) + 1;
    };
    const checklist = sample.map((s) => {
      const b: string[] = [];
      if (!s.decisionRecorded) {
        b.push("no assessment decision recorded");
        bump("no decision");
      }
      if (!s.internallyVerified) {
        b.push("not internally verified");
        bump("not verified");
      }
      if (s.evidenceCount < minEvidence) {
        b.push("too little evidence");
        bump("too little evidence");
      }
      if (s.evidenceUnreadable) {
        b.push(`${s.evidenceUnreadable} file(s) cannot be opened`);
        bump("unreadable files");
      }
      if (!s.authenticityStatementSigned) {
        b.push("authenticity statement not signed");
        bump("no authenticity statement");
      }
      if (s.openCorrectiveActions) {
        b.push(`${s.openCorrectiveActions} corrective action(s) open`);
        bump("open actions");
      }
      if (s.unresolvedAppeal) {
        b.push("appeal unresolved");
        bump("open appeal");
      }
      return { portfolioId: s.portfolioId, ready: !b.length, blockers: b };
    });
    return {
      ready: checklist.every((c) => c.ready),
      checklist,
      readyCount: checklist.filter((c) => c.ready).length,
      daysToVisit: Math.ceil((Date.parse(visitDate) - ctx.now().getTime()) / 86400000),
      blockerSummary: summary,
    };
  },
);
