import { defineService } from "../../core/service";
export default defineService<
  {
    submissions: Array<{
      portfolioId: string;
      learnerId: string;
      qualificationId: string;
      unitCodes: string[];
      previousAssessorId?: string;
    }>;
    reviewers: Array<{
      id: string;
      status: string;
      qualificationIds: string[];
      open: number;
      capacity: number;
      conflictLearnerIds: string[];
    }>;
    preferContinuity?: boolean;
  },
  {
    assignments: Array<{ portfolioId: string; reviewerId: string; reason: string }>;
    unassigned: Array<{ portfolioId: string; reason: string }>;
  }
>(
  {
    code: "POE-SUB-011",
    name: "Assign submissions to authorised reviewers",
    roles: ["programme_coordinator", "centre_manager"],
    covers: ["POE-SUB-012"],
  },
  ({ submissions, reviewers, preferContinuity = true }) => {
    const load = new Map(reviewers.map((r) => [r.id, r.open]));
    const out = {
      assignments: [] as Array<{ portfolioId: string; reviewerId: string; reason: string }>,
      unassigned: [] as Array<{ portfolioId: string; reason: string }>,
    };
    for (const s of submissions) {
      const ok = reviewers.filter(
        (r) =>
          r.status === "active" &&
          r.qualificationIds.includes(s.qualificationId) &&
          !r.conflictLearnerIds.includes(s.learnerId) &&
          (load.get(r.id) as number) < r.capacity,
      );
      if (!ok.length) {
        out.unassigned.push({
          portfolioId: s.portfolioId,
          reason: "no authorised, available, conflict-free reviewer",
        });
        continue;
      }
      const prev = preferContinuity ? ok.find((r) => r.id === s.previousAssessorId) : undefined;
      const pick =
        prev ??
        [...ok].sort(
          (a, b) =>
            (load.get(a.id) as number) - (load.get(b.id) as number) || a.id.localeCompare(b.id),
        )[0];
      load.set(pick.id, (load.get(pick.id) as number) + 1);
      out.assignments.push({
        portfolioId: s.portfolioId,
        reviewerId: pick.id,
        reason: prev ? "continuity with previous assessor" : "lowest current workload",
      });
    }
    return out;
  },
);
