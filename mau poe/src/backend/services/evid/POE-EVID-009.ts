import { defineService } from "../../core/service";
import { Problems, isoOk } from "../../core/validate";
export default defineService<
  {
    environment: { id: string; approved: boolean; approvalRef?: string };
    performedOn: string;
    durationMin: number;
    criterionIds: string[];
    equipment: string[];
    safetyBriefed: boolean;
    hazardousTask?: boolean;
    observerId?: string;
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-EVID-009",
    name: "Record demonstrations performed in approved practical environments",
    roles: ["trainer", "internal_assessor", "student", "attachment_supervisor"],
  },
  (r) => {
    const p = new Problems();
    p.check(
      r.environment.approved && !!r.environment.approvalRef,
      "practical environment must be approved with an approval reference",
    );
    p.check(isoOk(r.performedOn), "performance date invalid");
    p.check(r.durationMin > 0 && r.durationMin <= 600, "duration must be 1-600 minutes");
    p.check(r.criterionIds.length > 0, "link at least one criterion");
    p.check(r.equipment.length > 0, "list the equipment used");
    p.check(r.safetyBriefed, "safety briefing must be recorded");
    if (r.hazardousTask) p.check(!!r.observerId, "hazardous task requires a named observer");
    return { valid: p.ok, problems: p.list };
  },
);
