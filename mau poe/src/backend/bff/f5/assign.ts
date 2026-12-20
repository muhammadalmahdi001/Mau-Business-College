import { DAY_MS, queueNotification, type PortfolioDoc, type ReviewDoc } from "../../runtime/domain";
import { C } from "../../runtime/collections";
import type { X } from "./kit";

/**
 * Gives a portfolio to an assessor: the open review (if any) is closed as reassigned, a new review with a due date is opened,
 * the portfolio records its assessor and the assessor is told. One transaction, so a half-done assignment cannot be left behind.
 * Used by assignment, handover and conflict reassignment, which differ only in the rules checked before calling this.
 */
export function assignReview(
  x: X,
  portfolioId: string,
  assessorId: string,
  reason: string,
): { reviewId: string; replaced: string | null } {
  const store = x.c.app.store;
  const p = store.get<PortfolioDoc>(C.portfolio, portfolioId);
  if (!p) throw new Error("portfolio missing");
  const at = x.now.toISOString();
  const old = store.list<ReviewDoc>(
    C.review,
    (r) => r.portfolioId === portfolioId && r.status === "open",
  )[0];
  const reviewId = `R-${portfolioId}-${store.nextSeq("review.seq")}`;
  store.transaction((tx) => {
    if (old) tx.put(C.review, old.id, { ...old.doc, status: "reassigned", completedAt: at });
    tx.put(C.review, reviewId, {
      id: reviewId,
      portfolioId,
      assessorId,
      assignedAt: at,
      dueAt: old?.doc.dueAt ?? new Date(x.now.getTime() + 5 * DAY_MS).toISOString(),
      status: "open",
      escalationLevel: 0,
    } satisfies ReviewDoc);
    tx.put(C.portfolio, portfolioId, { ...p, assessorId, lastActivityAt: at });
    queueNotification(
      tx,
      {
        to: assessorId,
        channel: "inapp",
        template: "review.assigned",
        vars: { portfolioId, from: p.assessorId ?? "" },
        dedupeKey: `assign:${reviewId}`,
      },
      at,
    );
  });
  x.c.app.rt.audit({
    actor: x.actorId,
    action: "review.assigned",
    entity: "portfolio",
    entityId: portfolioId,
    data: { from: p.assessorId ?? null, to: assessorId, reason },
  });
  return { reviewId, replaced: old?.id ?? null };
}
