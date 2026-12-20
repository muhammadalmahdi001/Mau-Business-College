import { defineService, conflict, ensure } from "../../core/service";
export interface Concern {
  id: string;
  status: "raised" | "under_inquiry" | "resolved" | "referred";
  resolution?: "concern_not_substantiated" | "clarified_no_issue" | "substantiated_refer_to_policy";
  log: Array<{ at: string; by: string; to: string; note: string }>;
}
const NEXT: Record<string, string[]> = {
  raised: ["under_inquiry"],
  under_inquiry: ["resolved", "referred"],
  resolved: [],
  referred: [],
};
/** Neutral wording by design: an authenticity concern is an inquiry, never a finding of misconduct. */
export default defineService<
  { concern: Concern; to: Concern["status"]; resolution?: Concern["resolution"]; note: string },
  Concern
>(
  {
    code: "POE-QUAL-018",
    name: "Record authenticity concerns and their resolution",
    roles: ["internal_assessor", "rpl_assessor", "internal_verifier", "qa_officer"],
  },
  ({ concern: c, to, resolution, note }, ctx) => {
    if (!NEXT[c.status].includes(to)) throw conflict(`cannot move ${c.status} -> ${to}`);
    ensure(note.trim().length >= 15, "note required");
    if (to === "resolved") ensure(!!resolution, "resolution required");
    if (to === "referred")
      ensure(
        resolution === "substantiated_refer_to_policy",
        "referral must cite 'substantiated_refer_to_policy' and follow the institution's formal procedure",
      );
    return {
      ...c,
      status: to,
      resolution: resolution ?? c.resolution,
      log: [...c.log, { at: ctx.now().toISOString(), by: ctx.actor.id, to, note }],
    };
  },
);
