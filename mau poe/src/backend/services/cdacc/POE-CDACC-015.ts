import { defineService } from "../../core/service";
export default defineService<
  {
    assessmentDate: string;
    asOf: string;
    items: Array<{
      id: string;
      label: string;
      dueBeforeDays: number;
      done: boolean;
      owner: string;
      mandatory: boolean;
    }>;
  },
  {
    daysToAssessment: number;
    items: Array<{
      id: string;
      status: "done" | "due_soon" | "overdue" | "upcoming";
      dueOn: string;
      owner: string;
    }>;
    ready: boolean;
  }
>(
  {
    code: "POE-CDACC-015",
    name: "Support applicable external assessment preparation",
    roles: ["centre_manager", "programme_coordinator", "internal_assessor"],
    covers: ["POE-CDACC-016"],
  },
  ({ assessmentDate, asOf, items }) => {
    const out = items.map((i) => {
      const due = new Date(Date.parse(assessmentDate) - i.dueBeforeDays * 86400000)
        .toISOString()
        .slice(0, 10);
      const left = Math.floor((Date.parse(due) - Date.parse(asOf.slice(0, 10))) / 86400000);
      return {
        id: i.id,
        status: i.done
          ? ("done" as const)
          : left < 0
            ? ("overdue" as const)
            : left <= 7
              ? ("due_soon" as const)
              : ("upcoming" as const),
        dueOn: due,
        owner: i.owner,
      };
    });
    return {
      daysToAssessment: Math.floor(
        (Date.parse(assessmentDate) - Date.parse(asOf.slice(0, 10))) / 86400000,
      ),
      items: out,
      ready: items.every((i, k) => !i.mandatory || out[k].status === "done"),
    };
  },
);
