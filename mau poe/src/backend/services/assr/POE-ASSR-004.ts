import { defineService, ensure } from "../../core/service";
export interface A {
  id: string;
  openCount: number;
  capacity: number;
  qualified: boolean;
  conflicts?: string[];
  onLeave?: boolean;
}
/** Assigns each portfolio to the least-loaded qualified, non-conflicted assessor (POE-ASSR-001/003/004/026/027). */
export default defineService<
  { portfolios: Array<{ id: string; learnerId: string }>; assessors: A[] },
  {
    assignments: Array<{ portfolioId: string; assessorId: string }>;
    unassigned: Array<{ portfolioId: string; reason: string }>;
  }
>(
  {
    code: "POE-ASSR-004",
    name: "Support assessment queues",
    roles: ["programme_coordinator", "centre_manager", "qa_officer"],
    covers: ["POE-ASSR-001", "POE-ASSR-003", "POE-ASSR-027"],
  },
  ({ portfolios, assessors }) => {
    ensure(portfolios.length > 0, "no portfolios");
    const load = new Map(assessors.map((a) => [a.id, a.openCount]));
    const out = {
      assignments: [] as Array<{ portfolioId: string; assessorId: string }>,
      unassigned: [] as Array<{ portfolioId: string; reason: string }>,
    };
    for (const p of portfolios) {
      const ok = assessors
        .filter(
          (a) =>
            a.qualified &&
            !a.onLeave &&
            !(a.conflicts ?? []).includes(p.learnerId) &&
            (load.get(a.id) as number) < a.capacity,
        )
        .sort(
          (x, y) =>
            (load.get(x.id) as number) - (load.get(y.id) as number) || x.id.localeCompare(y.id),
        );
      if (!ok.length) {
        out.unassigned.push({
          portfolioId: p.id,
          reason: "no qualified, available, conflict-free assessor with capacity",
        });
        continue;
      }
      load.set(ok[0].id, (load.get(ok[0].id) as number) + 1);
      out.assignments.push({ portfolioId: p.id, assessorId: ok[0].id });
    }
    return out;
  },
);
