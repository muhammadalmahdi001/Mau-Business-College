import { defineService } from "../../core/service";
import { evidenceByCriterion } from "../../core/coverage";
import type { Criterion, Evidence } from "../../core/types";
export interface In {
  criteria: Criterion[];
  evidence: Evidence[];
  sections: Array<{ key: string; mandatory: boolean; filled: boolean }>;
  declarationsRequired: number;
  declarationsSigned: number;
  weights?: { criteria: number; sections: number; declarations: number };
}
/** Completeness is an administrative indicator; it is NOT a measure of competence (see POE-MAP-022). */
export default defineService<
  In,
  {
    criteriaPct: number;
    sectionsPct: number;
    declarationsPct: number;
    overallPct: number;
    label: string;
  }
>(
  { code: "POE-CORE-019", name: "Support portfolio completeness indicators", roles: "any" },
  (i) => {
    const w = i.weights ?? { criteria: 0.7, sections: 0.2, declarations: 0.1 };
    const req = i.criteria.filter((c) => c.required);
    const cov = evidenceByCriterion(req, i.evidence);
    const pct = (a: number, b: number) => (b === 0 ? 100 : Math.round((a / b) * 1000) / 10);
    const criteriaPct = pct([...cov.values()].filter((v) => v.length > 0).length, req.length);
    const ms = i.sections.filter((s) => s.mandatory);
    const sectionsPct = pct(ms.filter((s) => s.filled).length, ms.length);
    const declarationsPct = pct(
      Math.min(i.declarationsSigned, i.declarationsRequired),
      i.declarationsRequired,
    );
    const overallPct =
      Math.round(
        (criteriaPct * w.criteria + sectionsPct * w.sections + declarationsPct * w.declarations) *
          10,
      ) / 10;
    return {
      criteriaPct,
      sectionsPct,
      declarationsPct,
      overallPct,
      label: "administrative completeness - not a competence outcome",
    };
  },
);
