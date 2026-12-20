import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    portfolio: {
      id: string;
      learnerId: string;
      assessorId: string;
      unitCodes: string[];
      qualificationId: string;
    };
    verifier: {
      id: string;
      status: string;
      qualificationIds: string[];
      assessedLearnerIds: string[];
      taughtLearnerIds: string[];
      openCount: number;
      capacity: number;
    };
  },
  { assignment: { portfolioId: string; verifierId: string; at: string; by: string } }
>(
  {
    code: "POE-VER-001",
    name: "Assign internal verifiers",
    roles: ["qa_officer", "programme_coordinator"],
    covers: ["POE-VER-002"],
  },
  ({ portfolio: p, verifier: v }, ctx) => {
    ensure(v.status === "active", "verifier is not active");
    ensure(v.id !== p.assessorId, "verifier must not be the assessor of this portfolio");
    ensure(v.id !== p.learnerId, "verifier cannot be the learner");
    ensure(
      v.qualificationIds.includes(p.qualificationId),
      "verifier not authorised for this qualification",
    );
    ensure(
      !v.assessedLearnerIds.includes(p.learnerId) && !v.taughtLearnerIds.includes(p.learnerId),
      "verifier has prior involvement with this learner",
    );
    ensure(v.openCount < v.capacity, "verifier at capacity");
    return {
      assignment: {
        portfolioId: p.id,
        verifierId: v.id,
        at: ctx.now().toISOString(),
        by: ctx.actor.id,
      },
    };
  },
);
