import { defineService, conflict, ensure, forbidden } from "../../core/service";
export interface PA {
  status:
    | "scheduled"
    | "candidate_checked_in"
    | "in_progress"
    | "completed"
    | "recorded"
    | "cancelled";
  assessorId: string;
  learnerId: string;
  log: Array<{ at: string; by: string; to: string }>;
}
const NEXT: Record<string, string[]> = {
  scheduled: ["candidate_checked_in", "cancelled"],
  candidate_checked_in: ["in_progress", "cancelled"],
  in_progress: ["completed"],
  completed: ["recorded"],
  recorded: [],
  cancelled: [],
};
export default defineService<
  { assessment: PA; to: PA["status"]; identityConfirmed?: boolean; safetyBriefed?: boolean },
  PA
>(
  {
    code: "POE-CDACC-009",
    name: "Support the applicable practical assessment evidence workflow",
    roles: ["internal_assessor", "external_assessor", "centre_manager"],
  },
  ({ assessment: a, to, identityConfirmed, safetyBriefed }, ctx) => {
    if (!NEXT[a.status].includes(to)) throw conflict(`cannot move ${a.status} -> ${to}`);
    if (to === "candidate_checked_in")
      ensure(!!identityConfirmed, "confirm candidate identity first");
    if (to === "in_progress")
      ensure(!!safetyBriefed, "safety briefing must be recorded before starting");
    if (["in_progress", "completed", "recorded"].includes(to) && ctx.actor.id !== a.assessorId)
      throw forbidden("only the assigned assessor can run and record the assessment");
    return {
      ...a,
      status: to,
      log: [...a.log, { at: ctx.now().toISOString(), by: ctx.actor.id, to }],
    };
  },
);
