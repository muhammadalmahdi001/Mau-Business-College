import type { Criterion, Evidence } from "./types";
/** Evidence that counts toward *coverage* (not competence). Drafts, rejected, withdrawn, superseded and expired do not count. */
export const COVERING = new Set(["submitted", "accepted"]);
export function evidenceByCriterion(
  criteria: Criterion[],
  evidence: Evidence[],
): Map<string, Evidence[]> {
  const m = new Map<string, Evidence[]>(criteria.map((c) => [c.id, []]));
  for (const e of evidence) {
    if (!COVERING.has(e.status)) continue;
    for (const cid of e.criterionIds) m.get(cid)?.push(e);
  }
  return m;
}
