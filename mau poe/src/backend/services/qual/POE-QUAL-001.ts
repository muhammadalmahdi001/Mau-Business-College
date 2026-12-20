import { defineService, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
export interface CriterionRule {
  id: string;
  unitId: string;
  text: string;
  evidenceKinds?: string[];
  maxAgeDays?: number;
  minItems?: number;
  requireIndividual?: boolean;
  allowSimulated?: boolean;
  mandatory?: boolean;
}
/** Validity of evidence against what each mapped criterion requires: acceptable kinds, currency window, minimum number of items, individually produced where required, simulated evidence only where allowed, and evidence not expired. Returns, for each criterion, which items count, which are set aside and why. */
type In = { portfolioId: string; asOf?: string; rules?: CriterionRule[] };
export default defineService<
  In,
  {
    criteria: Array<{
      criterionId: string;
      valid: boolean;
      counting: string[];
      setAside: Array<{ evidenceId: string; reason: string }>;
      needs: number;
    }>;
    validPct: number;
  }
>(
  {
    code: "POE-QUAL-001",
    name: "Assess evidence validity against mapped requirements",
    roles: [
      "internal_assessor",
      "rpl_assessor",
      "internal_verifier",
      "external_assessor",
      "trainer",
      "qa_officer",
      "programme_coordinator",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const asOf = i.asOf ?? ctx.now().toISOString();
    const rules =
      i.rules ??
      rt.store
        .list<CriterionRule>(C2.criteria, (c) => p.unitIds.includes(c.unitId))
        .map((x) => x.doc);
    const ev = rt.store
      .list<EvidenceDoc>(C.evidence, (e) => e.portfolioId === p.id)
      .map((x) => x.doc);
    const out = rules.map((r) => {
      const need = r.minItems ?? 1;
      const counting: string[] = [];
      const aside: Array<{ evidenceId: string; reason: string }> = [];
      for (const e of ev.filter((x) => x.criterionIds.includes(r.id))) {
        const why = ["rejected", "superseded", "disposed", "draft"].includes(e.status as string)
          ? `status is ${e.status}`
          : e.validUntil && e.validUntil < asOf.slice(0, 10)
            ? `expired ${e.validUntil}`
            : r.evidenceKinds?.length && !r.evidenceKinds.includes(e.kind)
              ? `${e.kind} is not an accepted kind for this criterion`
              : r.maxAgeDays &&
                  (Date.parse(asOf) - Date.parse(e.collectedAt)) / 86400000 > r.maxAgeDays
                ? `older than ${r.maxAgeDays} days`
                : r.requireIndividual && e.individual === false
                  ? "group work where individual evidence is required"
                  : e.simulated && !r.allowSimulated
                    ? "simulated evidence is not allowed for this criterion"
                    : null;
        if (why) aside.push({ evidenceId: e.id, reason: why });
        else counting.push(e.id);
      }
      return {
        criterionId: r.id,
        valid: counting.length >= need,
        counting,
        setAside: aside,
        needs: Math.max(0, need - counting.length),
      };
    });
    return {
      criteria: out,
      validPct: out.length ? Math.round((out.filter((c) => c.valid).length / out.length) * 100) : 0,
    };
  },
);
