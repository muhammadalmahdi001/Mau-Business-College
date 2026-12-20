import { defineService, ensure, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import {
  queueNotification,
  type PortfolioDoc,
  type ReviewDoc,
  type StaffDoc,
} from "../../runtime/domain";
import sla from "./POE-AUTO-015";

export interface Ladder {
  reminderAtPct: number;
  supervisorAtPct: number;
  coordinatorAtPct: number;
  reassignAtPct: number;
}
export const DEFAULT_LADDER: Ladder = {
  reminderAtPct: 80,
  supervisorAtPct: 100,
  coordinatorAtPct: 150,
  reassignAtPct: 200,
};

/** The escalation level a review has reached for a given percentage of its SLA consumed. */
export function levelFor(pctUsed: number, l: Ladder = DEFAULT_LADDER): 0 | 1 | 2 | 3 | 4 {
  return pctUsed >= l.reassignAtPct
    ? 4
    : pctUsed >= l.coordinatorAtPct
      ? 3
      : pctUsed >= l.supervisorAtPct
        ? 2
        : pctUsed >= l.reminderAtPct
          ? 1
          : 0;
}

/**
 * Walks open reviews and escalates the ones whose business-hours SLA is being used up: 80% reminds the assessor, 100% tells
 * their supervisor, 150% tells every coordinator, 200% proposes reassignment. Each level is raised once (never downgraded)
 * and every notification carries a dedupe key, so running the sweep every 30 minutes is safe.
 */
export default defineService<
  { mode?: "sweep"; slaBusinessHours?: number; ladder?: Ladder; holidays?: string[] },
  {
    checked: number;
    escalated: Array<{ reviewId: string; from: number; to: number; pctUsed: number }>;
    reassignProposed: string[];
  }
>(
  {
    code: "POE-AUTO-004",
    name: "Escalate overdue assessor reviews on a ladder",
    roles: ["system_admin", "institution_admin", "centre_manager", "programme_coordinator"],
  },
  ({ slaBusinessHours = 40, ladder = DEFAULT_LADDER, holidays = [] }, ctx) => {
    const rt = needRt(ctx);
    ensure(slaBusinessHours > 0, "SLA must be positive");
    const nowIso = ctx.now().toISOString();
    const staff = new Map(rt.store.list<StaffDoc>(C.staff).map((s) => [s.id, s.doc]));
    const coordinators = [...staff.values()].filter(
      (s) => s.active && s.roles.includes("programme_coordinator"),
    );
    const out = {
      checked: 0,
      escalated: [] as Array<{ reviewId: string; from: number; to: number; pctUsed: number }>,
      reassignProposed: [] as string[],
    };
    for (const { id, doc: r } of rt.store.list<ReviewDoc>(C.review, (x) => x.status === "open")) {
      out.checked++;
      const p = rt.store.get<PortfolioDoc>(C.portfolio, r.portfolioId);
      const pauses =
        p?.state === "returned"
          ? [{ from: p.stateHistory.filter((h) => h.to === "returned").pop()?.at ?? nowIso }]
          : []; // clock stops while it waits on the learner
      const used = sla.execute(
        { startIso: r.assignedAt, endIso: nowIso, slaBusinessHours, holidays, pauses },
        ctx,
      );
      const pct = Math.round((used.businessHoursElapsed / slaBusinessHours) * 1000) / 10;
      const lvl = levelFor(pct, ladder);
      if (lvl <= r.escalationLevel) continue;
      const a = staff.get(r.assessorId);
      for (let step = r.escalationLevel + 1; step <= lvl; step++) {
        const vars = {
          portfolioId: r.portfolioId,
          reviewId: id,
          pctUsed: String(pct),
          dueAt: r.dueAt,
        };
        if (step === 1)
          queueNotification(
            rt.store,
            {
              to: r.assessorId,
              channel: "email",
              template: "review.reminder",
              vars,
              dedupeKey: `esc1:${id}`,
            },
            nowIso,
          );
        if (step === 2)
          queueNotification(
            rt.store,
            {
              to: a?.supervisorId ?? coordinators[0]?.id ?? r.assessorId,
              channel: "email",
              template: "review.overdue_supervisor",
              vars: { ...vars, assessorId: r.assessorId },
              dedupeKey: `esc2:${id}`,
              priority: "urgent",
            },
            nowIso,
          );
        if (step === 3)
          for (const c of coordinators)
            queueNotification(
              rt.store,
              {
                to: c.id,
                channel: "email",
                template: "review.overdue_coordinator",
                vars: { ...vars, assessorId: r.assessorId },
                dedupeKey: `esc3:${id}:${c.id}`,
                priority: "urgent",
              },
              nowIso,
            );
        if (step === 4) {
          out.reassignProposed.push(id);
          rt.bus.publish("review.reassign_proposed", {
            reviewId: id,
            portfolioId: r.portfolioId,
            assessorId: r.assessorId,
            pctUsed: pct,
          });
        }
      }
      rt.store.put(C.review, id, { ...r, escalationLevel: lvl, lastEscalatedAt: nowIso });
      if (lvl >= 2)
        rt.bus.publish("review.overdue", {
          reviewId: id,
          portfolioId: r.portfolioId,
          assessorId: r.assessorId,
          level: lvl,
          pctUsed: pct,
          learnerId: p?.learnerId,
        });
      out.escalated.push({ reviewId: id, from: r.escalationLevel, to: lvl, pctUsed: pct });
    }
    return out;
  },
);
