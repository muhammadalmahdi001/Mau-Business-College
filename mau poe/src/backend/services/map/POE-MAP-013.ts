import { defineService, ensure } from "../../core/service";
import type { Criterion, Evidence } from "../../core/types";
export interface In {
  evidence: Pick<Evidence, "id" | "portfolioId" | "status" | "criterionIds">;
  criterion: Criterion & { curriculumVersion?: string };
  portfolio: { id: string; curriculumVersion: string; unitIds: string[] };
  action: "add" | "remove";
}
/** Idempotent add/remove of an evidence-to-criterion link with portfolio, curriculum-version and locked-evidence checks. */
export default defineService<
  In,
  {
    criterionIds: string[];
    changed: boolean;
    event: { type: string; evidenceId: string; criterionId: string; by: string; at: string } | null;
  }
>(
  {
    code: "POE-MAP-013",
    name: "Map each evidence item to one or more applicable criteria",
    roles: ["student", "trainer", "internal_assessor"],
    covers: ["POE-MAP-014"],
  },
  ({ evidence: e, criterion: c, portfolio: p, action }, ctx) => {
    ensure(e.portfolioId === p.id, "evidence belongs to a different portfolio");
    ensure(p.unitIds.includes(c.unitId), "criterion is not in a unit of this portfolio");
    ensure(
      !c.curriculumVersion || c.curriculumVersion === p.curriculumVersion,
      "criterion belongs to a different curriculum version",
    );
    ensure(
      !["accepted", "rejected", "superseded"].includes(e.status),
      `evidence in status ${e.status} cannot be re-mapped`,
    );
    const has = e.criterionIds.includes(c.id);
    if ((action === "add") === has)
      return { criterionIds: e.criterionIds, changed: false, event: null };
    const ids =
      action === "add" ? [...e.criterionIds, c.id] : e.criterionIds.filter((x) => x !== c.id);
    return {
      criterionIds: ids,
      changed: true,
      event: {
        type: action === "add" ? "mapping.added" : "mapping.removed",
        evidenceId: e.id,
        criterionId: c.id,
        by: ctx.actor.id,
        at: ctx.now().toISOString(),
      },
    };
  },
);
