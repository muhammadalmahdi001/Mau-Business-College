import { defineService } from "../../core/service";
import { Problems, daysBetween } from "../../core/validate";
/** Trainer observations are formative support evidence: they never carry a competence outcome (that is the assessor's decision). */
export default defineService<
  {
    trainerId: string;
    trainerUnits: string[];
    unitId: string;
    observedOn: string;
    recordedOn: string;
    criterionIds: string[];
    notes: string;
    claimsCompetence?: boolean;
  },
  { valid: boolean; problems: string[]; evidenceWeight: "supporting" }
>(
  {
    code: "POE-EVID-010",
    name: "Capture trainer-observed practical activities",
    roles: ["trainer"],
  },
  (r, ctx) => {
    const p = new Problems();
    p.check(ctx.actor.id === r.trainerId, "observation must be recorded by the observing trainer");
    p.check(r.trainerUnits.includes(r.unitId), "trainer is not assigned to this unit");
    p.check(
      daysBetween(r.observedOn, r.recordedOn) >= 0 && daysBetween(r.observedOn, r.recordedOn) <= 7,
      "record within 7 days of the observation",
    );
    p.check(r.criterionIds.length > 0, "link criteria");
    p.check(r.notes.trim().length >= 40, "observation notes need at least 40 characters");
    p.check(!r.claimsCompetence, "trainer observations cannot state competence");
    return { valid: p.ok, problems: p.list, evidenceWeight: "supporting" as const };
  },
);
