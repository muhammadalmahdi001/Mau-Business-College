import { defineService, ensure, forbidden } from "../../core/service";
export default defineService<
  {
    action: { id: string; status: string; assigneeId: string; createdBy: string };
    closure: { evidenceRefs: string[]; summary: string };
    independentVerifierId?: string;
  },
  {
    action: {
      id: string;
      status: "verified_closed";
      closedBy: string;
      closedAt: string;
      evidenceRefs: string[];
    };
  }
>(
  {
    code: "POE-VER-030",
    name: "Support closure of verification actions with evidence",
    roles: ["internal_verifier", "qa_officer"],
  },
  ({ action: a, closure }, ctx) => {
    ensure(
      a.status === "completed",
      "action must be marked completed by the assignee before closure",
    );
    if (ctx.actor.id === a.assigneeId) throw forbidden("assignee cannot close their own action");
    ensure(closure.evidenceRefs.length > 0, "cite the evidence that the action was completed");
    ensure(closure.summary.trim().length >= 20, "closure summary required");
    return {
      action: {
        id: a.id,
        status: "verified_closed" as const,
        closedBy: ctx.actor.id,
        closedAt: ctx.now().toISOString(),
        evidenceRefs: closure.evidenceRefs,
      },
    };
  },
);
