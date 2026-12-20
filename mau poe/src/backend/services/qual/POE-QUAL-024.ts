import { defineService } from "../../core/service";
import type { Criterion, Evidence } from "../../core/types";
export default defineService<
  { criteria: Criterion[]; evidence: Evidence[] },
  Array<{ criterionId: string; state: "missing" | "rejected_only" | "in_progress" | "usable" }>
>(
  {
    code: "POE-QUAL-024",
    name: "Distinguish missing evidence from rejected evidence",
    roles: "any",
  },
  ({ criteria, evidence }) =>
    criteria.map((c) => {
      const ev = evidence.filter((e) => e.criterionIds.includes(c.id));
      const state = ev.some((e) => ["submitted", "accepted"].includes(e.status))
        ? "usable"
        : ev.some((e) => ["draft", "staged", "returned"].includes(e.status))
          ? "in_progress"
          : ev.some((e) => e.status === "rejected")
            ? "rejected_only"
            : "missing";
      return { criterionId: c.id, state };
    }),
);
