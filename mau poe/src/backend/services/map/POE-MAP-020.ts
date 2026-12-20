import { defineService, ensure } from "../../core/service";
export interface Mapping {
  evidenceId: string;
  criterionId: string;
  validFrom: string;
  validTo?: string;
  approvedBy?: string;
}
/** Approved mapping changes close the old row (validTo) rather than deleting it, so history is preserved. */
export default defineService<
  {
    mappings: Mapping[];
    evidenceId: string;
    fromCriterionId: string;
    toCriterionId: string;
    approvedBy: string;
    reason: string;
  },
  Mapping[]
>(
  {
    code: "POE-MAP-020",
    name: "Support approved mapping changes with historical preservation",
    roles: ["internal_assessor", "internal_verifier", "programme_coordinator"],
  },
  (i, ctx) => {
    ensure(i.approvedBy && i.approvedBy !== "", "approval required");
    ensure(i.reason.trim().length >= 5, "reason required");
    const open = i.mappings.find(
      (m) => m.evidenceId === i.evidenceId && m.criterionId === i.fromCriterionId && !m.validTo,
    );
    ensure(!!open, "no open mapping to change");
    ensure(
      !i.mappings.some(
        (m) => m.evidenceId === i.evidenceId && m.criterionId === i.toCriterionId && !m.validTo,
      ),
      "target mapping already exists",
    );
    const now = ctx.now().toISOString();
    return [
      ...i.mappings.map((m) => (m === open ? { ...m, validTo: now } : m)),
      {
        evidenceId: i.evidenceId,
        criterionId: i.toCriterionId,
        validFrom: now,
        approvedBy: i.approvedBy,
      },
    ];
  },
);
