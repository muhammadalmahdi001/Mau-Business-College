import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type { PortfolioDoc } from "../../runtime/domain";
export interface AssessmentEvent {
  id: string;
  portfolioId: string;
  taskId?: string;
  scheduledFor: string;
  status: "completed" | "incomplete" | "rescheduled" | "closed_incomplete";
  reason?:
    | "learner_absent"
    | "equipment_failure"
    | "assessor_absent"
    | "safety_stop"
    | "weather"
    | "candidate_unwell"
    | "insufficient_evidence"
    | "other";
  detail?: string;
  recordedBy: string;
  recordedAt: string;
  followUpBy?: string;
  rescheduledTo?: string;
  closedReason?: string;
}
type In =
  | {
      op: "record_incomplete";
      portfolioId: string;
      taskId?: string;
      scheduledFor: string;
      reason: NonNullable<AssessmentEvent["reason"]>;
      detail: string;
      followUpBy: string;
    }
  | { op: "reschedule"; id: string; newDate: string }
  | { op: "close"; id: string; reason: string }
  | { op: "open"; portfolioId?: string };
/** Incomplete assessment events must not vanish: the reason (from a fixed list) and detail are recorded, a follow-up date is required, rescheduling links the new date, and an incomplete event cannot be closed without a reason. `open` lists everything still unresolved, overdue follow-ups first. The learner is never penalised by default: reasons like equipment failure or assessor absence are labelled "no fault to the learner". */
const NO_FAULT = new Set(["equipment_failure", "assessor_absent", "safety_stop", "weather"]);
export default defineService<In, any>(
  {
    code: "POE-CONT-015",
    name: "Record incomplete assessment events",
    roles: [
      "internal_assessor",
      "rpl_assessor",
      "external_assessor",
      "trainer",
      "programme_coordinator",
      "centre_manager",
      "student",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const col = C2.events;
    const now = ctx.now().toISOString();
    const today = now.slice(0, 10);
    const staff = ctx.actor.roles.some((r) => r !== "student");
    if (i.op === "open") {
      const rows = rt.store
        .list<AssessmentEvent>(
          col,
          (e) =>
            ["incomplete", "rescheduled"].includes(e.status) &&
            (!i.portfolioId || e.portfolioId === i.portfolioId),
        )
        .map((x) => x.doc)
        .filter((e) => {
          if (staff) return true;
          return rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId)?.learnerId === ctx.actor.id;
        })
        .map((e) => ({
          ...e,
          followUpOverdue: !!e.followUpBy && e.followUpBy < today,
          noFaultToLearner: !!e.reason && NO_FAULT.has(e.reason),
        }))
        .sort(
          (a, b) =>
            Number(b.followUpOverdue) - Number(a.followUpOverdue) ||
            (a.followUpBy ?? "9").localeCompare(b.followUpBy ?? "9"),
        );
      return { events: rows, overdue: rows.filter((r) => r.followUpOverdue).length };
    }
    ensure(staff, "only staff record assessment events");
    if (i.op === "record_incomplete") {
      const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
      if (!p) throw notFound("portfolio not found");
      ensure(i.detail.trim().length >= 10, "describe what happened (at least 10 characters)");
      ensure(i.followUpBy >= today, "follow-up date cannot be in the past");
      ensure(
        i.scheduledFor <= now,
        "the event was scheduled in the future; it cannot be incomplete yet",
      );
      const id = `AE-${String(rt.store.nextSeq("event.seq")).padStart(6, "0")}`;
      const e: AssessmentEvent = {
        id,
        portfolioId: p.id,
        taskId: i.taskId,
        scheduledFor: i.scheduledFor,
        status: "incomplete",
        reason: i.reason,
        detail: i.detail.trim(),
        recordedBy: ctx.actor.id,
        recordedAt: now,
        followUpBy: i.followUpBy,
      };
      rt.store.put(col, id, e);
      rt.bus.publish(
        "assessment.incomplete",
        {
          eventId: id,
          portfolioId: p.id,
          learnerId: p.learnerId,
          userId: p.learnerId,
          reason: i.reason,
        },
        { actor: ctx.actor.id, entity: { kind: "assessment_event", id } },
      );
      return { event: e, noFaultToLearner: NO_FAULT.has(i.reason) };
    }
    const e = rt.store.get<AssessmentEvent>(col, i.id);
    if (!e) throw notFound("event not found");
    if (!["incomplete", "rescheduled"].includes(e.status)) throw conflict(`event is ${e.status}`);
    if (i.op === "reschedule") {
      ensure(i.newDate > today, "the new date must be in the future");
      rt.store.put(col, e.id, {
        ...e,
        status: "rescheduled",
        rescheduledTo: i.newDate,
        followUpBy: i.newDate,
      });
      return { rescheduledTo: i.newDate };
    }
    ensure(i.reason.trim().length >= 10, "explain why this is being closed without completion");
    if (e.reason === "learner_absent")
      ensure(
        ctx.actor.roles.some((r) => ["programme_coordinator", "centre_manager"].includes(r)),
        "closing a learner absence needs a coordinator or centre manager",
      );
    rt.store.put(col, e.id, { ...e, status: "closed_incomplete", closedReason: i.reason.trim() });
    rt.audit({
      actor: ctx.actor.id,
      action: "assessment_event.closed_incomplete",
      entity: "portfolio",
      entityId: e.portfolioId,
      data: { id: e.id },
    });
    return { closed: true };
  },
);
