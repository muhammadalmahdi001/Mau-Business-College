import { defineService } from "../../core/service";

export interface MethodItem {
  id: string;
  criterionIds: string[];
  kind: string;
  direct: boolean;
  authenticated: boolean;
}
export interface PortfolioMethodRule {
  minItems: number;
  minDistinctKinds: number;
  minDirectPct: number;
  requireAuthenticationInterviewAbovePct: number;
}
export interface PortfolioMethodOutput {
  suitable: boolean;
  problems: string[];
  directPct: number;
  criteriaWithOneItem: string[];
  authenticationInterviewNeeded: boolean;
  unauthenticatedItems: string[];
}

/** Decides whether a portfolio is a sound basis for a portfolio-method judgement and whether an authentication interview is required. */
export default defineService<
  { items: MethodItem[]; criterionIds: string[]; rule: PortfolioMethodRule },
  PortfolioMethodOutput
>(
  {
    code: "POE-ASMT-016",
    name: "Support portfolios as an assessment method",
    roles: ["internal_assessor", "rpl_assessor", "internal_verifier", "programme_coordinator"],
  },
  ({ items, criterionIds, rule }) => {
    const problems: string[] = [];
    if (items.length < rule.minItems)
      problems.push(`${items.length} item(s); the method needs at least ${rule.minItems}`);
    const kinds = new Set(items.map((i) => i.kind)).size;
    if (kinds < rule.minDistinctKinds)
      problems.push(`${kinds} kind(s) of evidence; at least ${rule.minDistinctKinds} are needed`);
    const directPct = items.length
      ? Math.round((items.filter((i) => i.direct).length / items.length) * 1000) / 10
      : 0;
    if (directPct < rule.minDirectPct)
      problems.push(`${directPct}% direct evidence; at least ${rule.minDirectPct}% is needed`);
    const count = new Map<string, number>();
    items.forEach((i) =>
      new Set(i.criterionIds).forEach((c) => count.set(c, (count.get(c) ?? 0) + 1)),
    );
    const missing = criterionIds.filter((c) => !count.has(c));
    if (missing.length) problems.push(`no items for criteria: ${missing.join(", ")}`);
    const unauthenticatedItems = items.filter((i) => !i.authenticated).map((i) => i.id);
    const authenticationInterviewNeeded =
      items.length > 0 &&
      (unauthenticatedItems.length / items.length) * 100 >
        rule.requireAuthenticationInterviewAbovePct;
    return {
      suitable: problems.length === 0,
      problems,
      directPct,
      criteriaWithOneItem: criterionIds.filter((c) => count.get(c) === 1),
      authenticationInterviewNeeded,
      unauthenticatedItems,
    };
  },
);
