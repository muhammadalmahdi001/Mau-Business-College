// A37 REG023 — compliance review history. Every review of a requirement is kept: who, when, outcome (confirmed / updated / issue found), what was checked, how much evidence was on file, and the next
// date. Recording a review updates the requirement's last-reviewed and next-review dates (cadence by category), moves status to "met" when confirmed with evidence, and to "in_progress" when an issue
// is found. The timeline per requirement and the cross-register "recent reviews" feed are read-only for auditors and inspectors.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { nextReviewFrom, reviewProblem, reviewTimeline } from "./a37-reg-rules.js";
import {
  evidenceCountOf,
  mayRead,
  mayWrite,
  ownerIdsOf,
  requirementOrFail,
} from "./reg-core-37.js";
export async function record(
  actor: { id: string; role: string },
  requirementId: string,
  r: { outcome: string; notes: string; nextDue?: Date },
  now = new Date(),
) {
  const owners = await ownerIdsOf(requirementId);
  if (!mayWrite(actor.role) && !owners.some((o) => o.userId === actor.id))
    return fail(403, "Only the owner, reviewer or quality office can record a review.");
  const req = await requirementOrFail(requirementId),
    evidence = await evidenceCountOf(requirementId, req.evidenceDocUrl),
    next = r.nextDue ?? nextReviewFrom(req.category, now, req.mandatory),
    bad = reviewProblem(
      { outcome: r.outcome, notes: r.notes, nextDue: next, evidenceCount: evidence },
      now,
    );
  if (bad) return fail(400, bad);
  const row = await prisma.requirementReview.create({
    data: {
      requirementId,
      reviewerId: actor.id,
      outcome: r.outcome,
      notes: r.notes.trim(),
      reviewedAt: now,
      nextDue: next,
      evidenceCount: evidence,
    },
  });
  await prisma.complianceRequirement.update({
    where: { id: requirementId },
    data: {
      lastReviewedAt: now,
      nextReviewDue: r.outcome === "issue_found" ? new Date(now.getTime() + 30 * 86_400_000) : next,
      ...(r.outcome === "confirmed"
        ? { status: "met" }
        : r.outcome === "issue_found"
          ? { status: "in_progress" }
          : {}),
    },
  });
  await audit(actor.id, "REQUIREMENT_REVIEWED", "ComplianceRequirement", requirementId, {
    outcome: r.outcome,
    reviewId: row.id,
  });
  return row;
}
export async function timeline(actor: { role: string }, requirementId: string) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const rs = await prisma.requirementReview.findMany({
      where: { requirementId },
      orderBy: { reviewedAt: "desc" },
      take: 100,
    }),
    signs = await prisma.requirementSignOff.findMany({
      where: { reviewId: { in: rs.map((x) => x.id) }, revokedAt: null },
      select: { reviewId: true, signedById: true, signedAt: true },
    });
  const t = reviewTimeline(
    rs.map((x) => ({
      id: x.id,
      reviewedAt: x.reviewedAt,
      outcome: x.outcome,
      reviewerId: x.reviewerId,
      signedOff: signs.some((s) => s.reviewId === x.id),
    })),
  );
  return {
    ...t,
    reviews: t.reviews.map((x) => ({
      ...x,
      ...(rs.find((y) => y.id === x.id)
        ? {
            notes: rs.find((y) => y.id === x.id)!.notes,
            evidenceCount: rs.find((y) => y.id === x.id)!.evidenceCount,
          }
        : {}),
      signedBy: signs.find((s) => s.reviewId === x.id)?.signedById ?? null,
    })),
  };
}
export async function recent(actor: { role: string }, days = 90, now = new Date()) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  const rs = await prisma.requirementReview.findMany({
    where: { reviewedAt: { gt: new Date(now.getTime() - days * 86_400_000) } },
    orderBy: { reviewedAt: "desc" },
    take: 200,
  });
  const reqs = await prisma.complianceRequirement.findMany({
    where: { id: { in: rs.map((r) => r.requirementId) } },
    select: { id: true, regulator: true, requirement: true },
    take: 200,
  });
  return rs.map((r) => ({ ...r, requirement: reqs.find((q) => q.id === r.requirementId) }));
}
