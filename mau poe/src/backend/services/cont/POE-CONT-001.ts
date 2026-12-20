import { defineService } from "../../core/service";
import { Problems, isoOk } from "../../core/validate";
const TYPES = [
  "observation",
  "questioning",
  "written_test",
  "practical_task",
  "project_checkpoint",
  "workplace_visit",
  "simulation_task",
];
export default defineService<
  {
    event: {
      type: string;
      unitId: string;
      learnerId: string;
      heldOn: string;
      assessorId: string;
      criterionIds: string[];
      summative: boolean;
      toolRef?: string;
      attended: boolean;
      reasonIfAbsent?: string;
    };
  },
  { valid: boolean; problems: string[]; status: "completed" | "incomplete" | "absent" }
>(
  {
    code: "POE-CONT-001",
    name: "Record continuous assessment events",
    roles: ["trainer", "internal_assessor"],
    covers: ["POE-CONT-013", "POE-CONT-015"],
  },
  ({ event: e }) => {
    const p = new Problems();
    p.check(TYPES.includes(e.type), `unknown event type ${e.type}`);
    p.check(isoOk(e.heldOn), "date invalid");
    if (e.attended) {
      p.check(e.criterionIds.length > 0, "link criteria");
      if (e.summative) p.check(!!e.toolRef, "summative event must record the approved tool used");
    } else p.check((e.reasonIfAbsent ?? "").trim().length >= 5, "reason for absence required");
    return {
      valid: p.ok,
      problems: p.list,
      status: !e.attended
        ? ("absent" as const)
        : e.criterionIds.length
          ? ("completed" as const)
          : ("incomplete" as const),
    };
  },
);
