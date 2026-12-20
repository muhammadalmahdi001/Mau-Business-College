import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    portfolio: {
      id: string;
      learnerId: string;
      qualificationId: string;
      unitCodes: string[];
      assessorId?: string;
    };
    assessor: {
      id: string;
      status: string;
      qualificationIds: string[];
      unitCodes?: string[];
      openCount: number;
      capacity: number;
      conflictLearnerIds: string[];
    };
    reason?: string;
  },
  {
    assignment: {
      portfolioId: string;
      assessorId: string;
      replaces?: string;
      at: string;
      by: string;
    };
    warnings: string[];
  }
>(
  {
    code: "POE-ASSR-001",
    name: "Assign authorised assessors to portfolios",
    roles: ["programme_coordinator", "centre_manager"],
  },
  ({ portfolio: p, assessor: a, reason }, ctx) => {
    ensure(a.status === "active", "assessor is not active");
    ensure(
      a.qualificationIds.includes(p.qualificationId),
      "assessor not authorised for this qualification",
    );
    ensure(
      !a.conflictLearnerIds.includes(p.learnerId) && a.id !== p.learnerId,
      "declared conflict of interest with this learner",
    );
    ensure(a.openCount < a.capacity, "assessor is at capacity");
    if (p.assessorId && p.assessorId !== a.id)
      ensure((reason ?? "").trim().length >= 10, "reason required when replacing an assessor");
    const warnings: string[] = [];
    if (a.unitCodes) {
      const miss = p.unitCodes.filter((u) => !a.unitCodes!.includes(u));
      if (miss.length) warnings.push(`assessor not listed for units: ${miss.join(", ")}`);
    }
    if (a.openCount >= a.capacity - 2) warnings.push("assessor near capacity");
    return {
      assignment: {
        portfolioId: p.id,
        assessorId: a.id,
        replaces: p.assessorId && p.assessorId !== a.id ? p.assessorId : undefined,
        at: ctx.now().toISOString(),
        by: ctx.actor.id,
      },
      warnings,
    };
  },
);
