import { defineService, ensure } from "../../core/service";

export interface AppealReviewer {
  id: string;
  active: boolean;
  qualified: boolean;
  open: number;
  capacity: number;
  employerId?: string;
  declaredConflictLearnerIds: string[];
}
export interface AppealAssignInput {
  learnerId: string;
  involvedPersonIds: string[];
  involvedEmployerIds?: string[];
  reviewers: AppealReviewer[];
  panelSize?: number;
}
export interface AppealAssignOutput {
  assigned: string[];
  rejected: Array<{ id: string; why: string }>;
  shortfall: number;
}

/** Chooses independent appeal reviewers: nobody who assessed, verified or was involved in the decision, no conflicts, qualified, with capacity. */
export default defineService<AppealAssignInput, AppealAssignOutput>(
  {
    code: "POE-APPEAL-006",
    name: "Assign appeals to authorised independent reviewers",
    roles: ["programme_coordinator", "qa_officer", "institution_admin"],
  },
  ({ learnerId, involvedPersonIds, involvedEmployerIds = [], reviewers, panelSize = 1 }) => {
    ensure(panelSize >= 1 && panelSize <= 5, "panel size must be 1 to 5");
    const rejected: AppealAssignOutput["rejected"] = [];
    const ok: AppealReviewer[] = [];
    for (const r of reviewers) {
      if (involvedPersonIds.includes(r.id) || r.id === learnerId)
        rejected.push({ id: r.id, why: "was involved in the decision or is the learner" });
      else if (!r.active) rejected.push({ id: r.id, why: "not active" });
      else if (!r.qualified) rejected.push({ id: r.id, why: "not qualified to review appeals" });
      else if (r.declaredConflictLearnerIds.includes(learnerId))
        rejected.push({ id: r.id, why: "has declared a conflict with this learner" });
      else if (r.employerId && involvedEmployerIds.includes(r.employerId))
        rejected.push({ id: r.id, why: "works for an organisation involved in the decision" });
      else if (r.open >= r.capacity) rejected.push({ id: r.id, why: "at capacity" });
      else ok.push(r);
    }
    const assigned = ok
      .sort((a, b) => a.open / a.capacity - b.open / b.capacity || a.id.localeCompare(b.id))
      .slice(0, panelSize)
      .map((r) => r.id);
    return { assigned, rejected, shortfall: Math.max(0, panelSize - assigned.length) };
  },
);
