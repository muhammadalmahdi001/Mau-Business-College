import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    assessorId: string;
    learnerId: string;
    authorisedForUnit: boolean;
    criteria: Array<{
      criterionId: string;
      observed: boolean;
      outcome?: "met" | "not_met";
      note?: string;
    }>;
    declaration: boolean;
    conflict?: boolean;
  },
  { valid: boolean; problems: string[]; recommendation: "all_met" | "some_not_met" | "incomplete" }
>(
  {
    code: "POE-EVID-011",
    name: "Capture assessor-observed practical activities",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
  },
  (r, ctx) => {
    const p = new Problems();
    p.check(ctx.actor.id === r.assessorId, "recorded by a different person");
    p.check(r.authorisedForUnit, "assessor not authorised for this unit");
    p.check(r.assessorId !== r.learnerId && !r.conflict, "conflict of interest");
    p.check(r.declaration, "assessor declaration required");
    p.check(r.criteria.length > 0, "no criteria observed");
    for (const c of r.criteria) {
      if (c.observed) p.check(!!c.outcome, `${c.criterionId}: outcome required when observed`);
      if (c.outcome === "not_met")
        p.check((c.note ?? "").trim().length >= 15, `${c.criterionId}: explain what was not met`);
    }
    const obs = r.criteria.filter((c) => c.observed);
    const rec =
      !obs.length || obs.length < r.criteria.length
        ? "incomplete"
        : obs.every((c) => c.outcome === "met")
          ? "all_met"
          : "some_not_met";
    return { valid: p.ok, problems: p.list, recommendation: rec };
  },
);
