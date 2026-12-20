import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
/** Virtual / blended-learning (VBL) evidence coverage: share of learners whose portfolio has the required kinds of virtual evidence (recorded sessions, simulations, uploaded work products), the mix by evidence kind, and the share marked simulated (which assessors must treat differently from real workplace performance). */
export default defineService<
  { programmeId: string; requiredKinds: string[]; minPerKind?: number },
  {
    learners: number;
    compliant: number;
    byKind: Record<string, number>;
    simulatedPct: number;
    missingByKind: Record<string, number>;
    shortfalls: Array<{ learnerId: string; portfolioId: string; missingKinds: string[] }>;
  }
>(
  {
    code: "POE-REP-018",
    name: "Report VBL evidence coverage",
    roles: [
      "programme_coordinator",
      "qa_officer",
      "institution_admin",
      "trainer",
      "internal_verifier",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const need = i.minPerKind ?? 1;
    const ports = rt.store
      .list<PortfolioDoc>(
        C.portfolio,
        (p) => p.programmeId === i.programmeId && !["withdrawn"].includes(p.state),
      )
      .map((x) => x.doc);
    const byKind: Record<string, number> = {};
    const missing: Record<string, number> = {};
    let total = 0;
    let sim = 0;
    const short: Array<{ learnerId: string; portfolioId: string; missingKinds: string[] }> = [];
    for (const p of ports) {
      const ev = rt.store
        .list<EvidenceDoc>(C.evidence, (e) => e.portfolioId === p.id && e.status !== "rejected")
        .map((x) => x.doc);
      for (const e of ev) {
        byKind[e.kind] = (byKind[e.kind] ?? 0) + 1;
        total++;
        if (e.simulated) sim++;
      }
      const m = i.requiredKinds.filter((k) => ev.filter((e) => e.kind === k).length < need);
      for (const k of m) missing[k] = (missing[k] ?? 0) + 1;
      if (m.length) short.push({ learnerId: p.learnerId, portfolioId: p.id, missingKinds: m });
    }
    return {
      learners: ports.length,
      compliant: ports.length - short.length,
      byKind,
      simulatedPct: total ? Math.round((sim / total) * 1000) / 10 : 0,
      missingByKind: missing,
      shortfalls: short,
    };
  },
);
