import { conflict, defineService, ensure, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import {
  queueNotification,
  type PortfolioDoc,
  type ReviewDoc,
  type StaffDoc,
} from "../../runtime/domain";
import { addWorkingDays } from "../../core/validate";

export interface Candidate {
  id: string;
  roles: string[];
  active: boolean;
  capacity: number;
  units?: string[];
  programmes?: string[];
  conflictsWith?: string[];
  onLeave?: Array<{ from: string; to: string }>;
  openReviews: number;
}
export interface Choice {
  assessorId: string | null;
  ranked: Array<{ id: string; score: number; reason: string }>;
  rejected: Array<{ id: string; reason: string }>;
}

/**
 * Pure selection rule (exported for the preview panel): an assessor must be active, hold an assessor role, not be the learner's
 * trainer, not be in conflict with the learner, not be on leave, be within capacity and cover the programme. Among eligible
 * assessors the least-loaded wins; ties go to the one who has had the longest gap since their last assignment, then by id.
 */
export function chooseAssessor(
  p: { learnerId: string; trainerId?: string; programmeId: string },
  cands: Candidate[],
  nowIso: string,
  lastAssignedAt: Record<string, string> = {},
): Choice {
  const rejected: Choice["rejected"] = [];
  const ok: Array<{ c: Candidate; load: number }> = [];
  for (const c of cands) {
    const assessor = c.roles.includes("internal_assessor") || c.roles.includes("rpl_assessor");
    const reason = !c.active
      ? "inactive"
      : !assessor
        ? "not an assessor"
        : c.id === p.trainerId
          ? "is the learner's trainer (independence)"
          : c.id === p.learnerId
            ? "is the learner"
            : c.conflictsWith?.includes(p.learnerId)
              ? "declared conflict with this learner"
              : c.onLeave?.some((l) => l.from <= nowIso && nowIso <= l.to)
                ? "on leave"
                : c.programmes && c.programmes.length && !c.programmes.includes(p.programmeId)
                  ? "does not cover this programme"
                  : c.openReviews >= c.capacity
                    ? `at capacity (${c.openReviews}/${c.capacity})`
                    : null;
    if (reason) rejected.push({ id: c.id, reason });
    else ok.push({ c, load: c.openReviews / Math.max(1, c.capacity) });
  }
  ok.sort(
    (a, b) =>
      a.load - b.load ||
      (lastAssignedAt[a.c.id] ?? "").localeCompare(lastAssignedAt[b.c.id] ?? "") ||
      a.c.id.localeCompare(b.c.id),
  );
  return {
    assessorId: ok[0]?.c.id ?? null,
    ranked: ok.map((x) => ({
      id: x.c.id,
      score: Math.round((1 - x.load) * 1000) / 1000,
      reason: `load ${x.c.openReviews}/${x.c.capacity}`,
    })),
    rejected,
  };
}

export default defineService<
  { portfolioId: string; reviewBusinessDays?: number },
  {
    assigned: boolean;
    assessorId?: string;
    reviewId?: string;
    dueAt?: string;
    reason?: string;
    rejected: Choice["rejected"];
  }
>(
  {
    code: "POE-AUTO-003",
    name: "Automatically assign an independent assessor on submission",
    roles: ["system_admin", "institution_admin", "programme_coordinator", "centre_manager"],
  },
  ({ portfolioId, reviewBusinessDays = 5 }, ctx) => {
    const rt = needRt(ctx);
    ensure(portfolioId, "portfolioId is required");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, portfolioId);
    if (!p) throw notFound(`portfolio ${portfolioId} not found`);
    if (!["submitted", "under_review"].includes(p.state))
      throw conflict(`portfolio is ${p.state}; only submitted portfolios are assigned`);
    const existing = rt.store.list<ReviewDoc>(
      C.review,
      (r) => r.portfolioId === portfolioId && r.status === "open",
    )[0];
    if (existing)
      return {
        assigned: true,
        assessorId: existing.doc.assessorId,
        reviewId: existing.id,
        dueAt: existing.doc.dueAt,
        reason: "already assigned",
        rejected: [],
      };
    const nowIso = ctx.now().toISOString();
    const open = new Map<string, number>();
    const last: Record<string, string> = {};
    for (const { doc: r } of rt.store.list<ReviewDoc>(C.review)) {
      if (r.status === "open") open.set(r.assessorId, (open.get(r.assessorId) ?? 0) + 1);
      if (!last[r.assessorId] || r.assignedAt > last[r.assessorId])
        last[r.assessorId] = r.assignedAt;
    }
    const cands: Candidate[] = rt.store.list<StaffDoc>(C.staff).map(({ doc: s }) => ({
      id: s.id,
      roles: s.roles,
      active: s.active,
      capacity: s.capacity,
      programmes: s.programmes,
      conflictsWith: s.conflictsWith,
      onLeave: s.onLeave,
      openReviews: open.get(s.id) ?? 0,
    }));
    const choice = chooseAssessor(p, cands, nowIso, last);
    if (!choice.assessorId) {
      rt.bus.publish("review.unassignable", {
        portfolioId,
        learnerId: p.learnerId,
        rejected: choice.rejected,
      });
      return {
        assigned: false,
        reason: "no eligible assessor; coordinator alerted",
        rejected: choice.rejected,
      };
    }
    const dueAt = addWorkingDays(nowIso, reviewBusinessDays);
    const id = `R-${portfolioId}-${rt.store.nextSeq("review.seq")}`;
    rt.store.transaction((tx) => {
      tx.put(C.review, id, {
        id,
        portfolioId,
        assessorId: choice.assessorId!,
        assignedAt: nowIso,
        dueAt,
        status: "open",
        escalationLevel: 0,
      } satisfies ReviewDoc);
      tx.put(C.portfolio, portfolioId, {
        ...p,
        assessorId: choice.assessorId!,
        lastActivityAt: nowIso,
      });
      queueNotification(
        tx,
        {
          to: choice.assessorId!,
          channel: "email",
          template: "review.assigned",
          vars: { portfolioId, dueAt },
          dedupeKey: `assigned:${id}`,
        },
        nowIso,
      );
    });
    rt.audit({
      actor: ctx.actor.id,
      action: "review.assigned",
      entity: "portfolio",
      entityId: portfolioId,
      data: { assessorId: choice.assessorId, ranked: choice.ranked.slice(0, 3) },
    });
    rt.bus.publish(
      "review.assigned",
      { portfolioId, learnerId: p.learnerId, assessorId: choice.assessorId, reviewId: id, dueAt },
      { entity: { kind: "portfolio", id: portfolioId } },
    );
    return {
      assigned: true,
      assessorId: choice.assessorId,
      reviewId: id,
      dueAt,
      rejected: choice.rejected,
    };
  },
);
