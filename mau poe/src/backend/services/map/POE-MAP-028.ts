import { defineService, ensure, conflict, forbidden } from "../../core/service";
export interface ChangeRequest {
  id: string;
  status: "proposed" | "reviewed" | "approved" | "rejected";
  proposedBy: string;
  reviewedBy?: string;
  approvedBy?: string;
  history: Array<{ at: string; by: string; to: string; note: string }>;
}
const NEXT: Record<string, string[]> = {
  proposed: ["reviewed", "rejected"],
  reviewed: ["approved", "rejected"],
  approved: [],
  rejected: [],
};
/** Mapping change approval: propose -> review -> approve, three different people, every step logged. */
export default defineService<
  { request: ChangeRequest; to: "reviewed" | "approved" | "rejected"; note: string },
  ChangeRequest
>(
  {
    code: "POE-MAP-028",
    name: "Maintain mapping approval and change history",
    roles: ["internal_verifier", "qa_officer", "programme_coordinator"],
  },
  ({ request: r, to, note }, ctx) => {
    if (!NEXT[r.status].includes(to)) throw conflict(`cannot move ${r.status} -> ${to}`);
    ensure(note.trim().length >= 10, "note of at least 10 characters required");
    if (to === "reviewed" && ctx.actor.id === r.proposedBy)
      throw forbidden("reviewer must differ from the proposer");
    if (to === "approved" && [r.proposedBy, r.reviewedBy].includes(ctx.actor.id))
      throw forbidden("approver must differ from proposer and reviewer");
    return {
      ...r,
      status: to,
      reviewedBy: to === "reviewed" ? ctx.actor.id : r.reviewedBy,
      approvedBy: to === "approved" ? ctx.actor.id : r.approvedBy,
      history: [...r.history, { at: ctx.now().toISOString(), by: ctx.actor.id, to, note }],
    };
  },
);
