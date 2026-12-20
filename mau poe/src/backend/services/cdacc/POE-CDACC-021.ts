import { defineService } from "../../core/service";
/** Tracks required assessment documentation against a CONFIGURED list (entries come from the college's reading of the official guidelines; none are assumed here). */
export default defineService<
  {
    required: Array<{
      key: string;
      label: string;
      dueBeforeAssessmentDays: number;
      mandatory: boolean;
      sourceReference: string;
    }>;
    held: Array<{ key: string; receivedOn: string; verified: boolean }>;
    assessmentDate: string;
    asOf: string;
  },
  {
    items: Array<{
      key: string;
      status: "ok" | "missing" | "unverified" | "overdue";
      dueOn: string;
    }>;
    readyForAssessment: boolean;
    unsourcedRequirements: string[];
  }
>(
  {
    code: "POE-CDACC-021",
    name: "Track required assessment documentation",
    roles: ["centre_manager", "programme_coordinator", "registrar", "qa_officer"],
    covers: ["POE-CDACC-022"],
  },
  ({ required, held, assessmentDate, asOf }) => {
    const items = required.map((r) => {
      const h = held.find((x) => x.key === r.key);
      const due = new Date(Date.parse(assessmentDate) - r.dueBeforeAssessmentDays * 86400000)
        .toISOString()
        .slice(0, 10);
      const status = !h
        ? due < asOf.slice(0, 10)
          ? ("overdue" as const)
          : ("missing" as const)
        : h.verified
          ? ("ok" as const)
          : ("unverified" as const);
      return { key: r.key, status, dueOn: due };
    });
    return {
      items,
      readyForAssessment: required.every((r, i) => !r.mandatory || items[i].status === "ok"),
      unsourcedRequirements: required.filter((r) => !r.sourceReference.trim()).map((r) => r.key),
    };
  },
);
