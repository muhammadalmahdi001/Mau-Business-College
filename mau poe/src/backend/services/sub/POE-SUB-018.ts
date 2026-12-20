import { defineService, ensure, forbidden } from "../../core/service";
export default defineService<
  {
    currentDue: string;
    requestedUntil: string;
    reason: string;
    priorExtensions: number;
    maxExtensions?: number;
    maxDaysPerExtension?: number;
    learnerId: string;
  },
  {
    extension: {
      newDue: string;
      grantedBy: string;
      at: string;
      reason: string;
      extensionNo: number;
    };
  }
>(
  {
    code: "POE-SUB-018",
    name: "Support authorised deadline extensions",
    roles: ["programme_coordinator", "registrar", "centre_manager"],
    covers: ["POE-SUB-019"],
  },
  (i, ctx) => {
    if (ctx.actor.id === i.learnerId) throw forbidden("cannot grant own extension");
    ensure(i.reason.trim().length >= 15, "documented reason required");
    ensure(i.requestedUntil > i.currentDue, "extension must be later than current due date");
    ensure(
      i.priorExtensions < (i.maxExtensions ?? 2),
      "maximum number of extensions reached; use a documented exception",
    );
    const days =
      (new Date(i.requestedUntil).getTime() - new Date(i.currentDue).getTime()) / 86400000;
    ensure(days <= (i.maxDaysPerExtension ?? 30), "extension exceeds the permitted length");
    return {
      extension: {
        newDue: i.requestedUntil,
        grantedBy: ctx.actor.id,
        at: ctx.now().toISOString(),
        reason: i.reason,
        extensionNo: i.priorExtensions + 1,
      },
    };
  },
);
