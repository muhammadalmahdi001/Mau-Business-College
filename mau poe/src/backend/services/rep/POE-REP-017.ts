import { defineService, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
/** Workplace-evidence coverage: for programmes with a workplace component, share of learners with the required amount of employer/supervisor-sourced evidence (count, distinct weeks covered, supervisor sign-off present) and the learners who fall short. */
export default defineService<
  { programmeId: string; minItems: number; minWeeks?: number; requireSupervisorSource?: boolean },
  {
    learners: number;
    compliant: number;
    compliantPct: number;
    shortfalls: Array<{
      learnerId: string;
      portfolioId: string;
      items: number;
      weeks: number;
      reasons: string[];
    }>;
  }
>(
  {
    code: "POE-REP-017",
    name: "Report workplace evidence coverage",
    roles: [
      "programme_coordinator",
      "qa_officer",
      "institution_admin",
      "centre_manager",
      "trainer",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const ports = rt.store
      .list<PortfolioDoc>(
        C.portfolio,
        (p) =>
          p.programmeId === i.programmeId &&
          !["withdrawn", "archived"].includes(p.state) &&
          (!ctx.actor.roles.includes("trainer") ||
            ctx.actor.roles.length > 1 ||
            p.trainerId === ctx.actor.id),
      )
      .map((x) => x.doc);
    const weekOf = (iso: string) => {
      const d = new Date(iso);
      const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      const j = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
      return `${d.getUTCFullYear()}-${Math.floor((t - j.getTime()) / 604800000)}`;
    };
    const shortfalls = ports
      .map((p) => {
        const ev = rt.store
          .list<EvidenceDoc>(
            C.evidence,
            (e) =>
              e.portfolioId === p.id &&
              e.status !== "rejected" &&
              ["employer", "supervisor", "workplace"].includes(String(e.source)),
          )
          .map((x) => x.doc);
        const weeks = new Set(ev.map((e) => weekOf(e.collectedAt))).size;
        const reasons: string[] = [];
        if (ev.length < i.minItems) reasons.push(`${ev.length} of ${i.minItems} workplace items`);
        if (i.minWeeks && weeks < i.minWeeks)
          reasons.push(`${weeks} of ${i.minWeeks} weeks covered`);
        if (i.requireSupervisorSource && !ev.some((e) => e.source === "supervisor"))
          reasons.push("no supervisor-sourced evidence");
        return { learnerId: p.learnerId, portfolioId: p.id, items: ev.length, weeks, reasons };
      })
      .filter((s) => s.reasons.length);
    return {
      learners: ports.length,
      compliant: ports.length - shortfalls.length,
      compliantPct: ports.length
        ? Math.round(((ports.length - shortfalls.length) / ports.length) * 100)
        : 0,
      shortfalls,
    };
  },
);
