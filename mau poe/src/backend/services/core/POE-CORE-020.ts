import { defineService } from "../../core/service";
export interface Ev {
  at: string;
  actor: string;
  action: string;
}
export default defineService<
  { events: Ev[] },
  {
    total: number;
    byAction: Record<string, number>;
    byActor: Record<string, number>;
    first?: string;
    last?: string;
    outOfOrder: number;
  }
>(
  {
    code: "POE-CORE-020",
    name: "Support portfolio-level audit summaries",
    roles: ["internal_verifier", "qa_officer", "auditor", "institution_admin", "internal_assessor"],
  },
  ({ events }) => {
    const byAction: Record<string, number> = {};
    const byActor: Record<string, number> = {};
    let oo = 0;
    events.forEach((e, i) => {
      byAction[e.action] = (byAction[e.action] ?? 0) + 1;
      byActor[e.actor] = (byActor[e.actor] ?? 0) + 1;
      if (i && e.at < events[i - 1].at) oo++;
    });
    const ts = events.map((e) => e.at).sort();
    return {
      total: events.length,
      byAction,
      byActor,
      first: ts[0],
      last: ts[ts.length - 1],
      outOfOrder: oo,
    };
  },
);
