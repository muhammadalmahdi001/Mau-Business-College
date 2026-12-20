import { defineService, conflict } from "../../core/service";
export interface Del {
  status: "queued" | "sent" | "delivered" | "failed" | "bounced" | "suppressed";
  attempts: number;
  history: Array<{ at: string; to: string; detail?: string }>;
}
const OK: Record<string, string[]> = {
  queued: ["sent", "failed", "suppressed"],
  sent: ["delivered", "bounced", "failed"],
  failed: ["queued"],
  delivered: [],
  bounced: [],
  suppressed: [],
};
export default defineService<{ delivery: Del; to: Del["status"]; detail?: string }, Del>(
  {
    code: "POE-NOT-016",
    name: "Record notification delivery status where available",
    roles: "any",
  },
  ({ delivery: d, to, detail }, ctx) => {
    if (!OK[d.status].includes(to)) throw conflict(`delivery cannot move ${d.status} -> ${to}`);
    return {
      status: to,
      attempts: to === "queued" ? d.attempts + 1 : d.attempts,
      history: [...d.history, { at: ctx.now().toISOString(), to, detail }],
    };
  },
);
