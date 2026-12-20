import { defineService } from "../../core/service";

export interface WorkloadAssessor {
  id: string;
  capacity: number;
  qualificationIds: string[];
  conflictLearnerIds?: string[];
}
export interface WorkloadItem {
  portfolioId: string;
  learnerId: string;
  assessorId: string;
  qualificationId: string;
  started: boolean;
}
export interface WorkloadOutput {
  loads: Array<{
    assessorId: string;
    open: number;
    capacity: number;
    utilisationPct: number;
    status: "overloaded" | "balanced" | "spare_capacity";
  }>;
  moves: Array<{ portfolioId: string; from: string; to: string }>;
  stillOverloaded: string[];
}

/** Proposes the smallest set of moves that relieves overloaded assessors; only unstarted work moves, to qualified assessors without conflicts. */
export default defineService<
  { assessors: WorkloadAssessor[]; items: WorkloadItem[]; spareBelowPct?: number },
  WorkloadOutput
>(
  {
    code: "POE-ASSR-003",
    name: "Support assessor workload management",
    roles: ["programme_coordinator", "centre_manager", "qa_officer"],
  },
  ({ assessors, items, spareBelowPct = 70 }) => {
    const open = new Map(
      assessors.map((a) => [a.id, items.filter((i) => i.assessorId === a.id).length]),
    );
    const cap = new Map(assessors.map((a) => [a.id, a.capacity]));
    const status = (id: string) => {
      const u = (open.get(id)! / cap.get(id)!) * 100;
      return u > 100 ? "overloaded" : u < spareBelowPct ? "spare_capacity" : "balanced";
    };
    const moves: WorkloadOutput["moves"] = [];
    const over = assessors
      .filter((a) => open.get(a.id)! > a.capacity)
      .sort((a, b) => open.get(b.id)! - b.capacity - (open.get(a.id)! - a.capacity));
    for (const a of over) {
      const movable = items
        .filter(
          (i) =>
            i.assessorId === a.id &&
            !i.started &&
            !moves.some((m) => m.portfolioId === i.portfolioId),
        )
        .sort((x, y) => x.portfolioId.localeCompare(y.portfolioId));
      for (const it of movable) {
        if (open.get(a.id)! <= a.capacity) break;
        const targets = assessors
          .filter(
            (t) =>
              t.id !== a.id &&
              t.qualificationIds.includes(it.qualificationId) &&
              !(t.conflictLearnerIds ?? []).includes(it.learnerId) &&
              open.get(t.id)! < t.capacity,
          )
          .sort(
            (p, q) =>
              open.get(p.id)! / p.capacity - open.get(q.id)! / q.capacity ||
              p.id.localeCompare(q.id),
          );
        if (!targets.length) continue;
        const to = targets[0];
        moves.push({ portfolioId: it.portfolioId, from: a.id, to: to.id });
        open.set(a.id, open.get(a.id)! - 1);
        open.set(to.id, open.get(to.id)! + 1);
      }
    }
    const loads = assessors.map((a) => ({
      assessorId: a.id,
      open: open.get(a.id)!,
      capacity: a.capacity,
      utilisationPct: Math.round((open.get(a.id)! / a.capacity) * 1000) / 10,
      status: status(a.id) as "overloaded" | "balanced" | "spare_capacity",
    }));
    return {
      loads,
      moves,
      stillOverloaded: loads.filter((l) => l.status === "overloaded").map((l) => l.assessorId),
    };
  },
);
