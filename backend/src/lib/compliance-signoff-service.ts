// A37 REG030 — compliance review sign-off. A review becomes official only when a second person — principal or quality office, never the reviewer — signs it off, with a statement. Sign-off is refused when
// the review found an issue, when there is no evidence on file, when no source citation has been verified, or while applicability is still "under review". A sign-off can be revoked (with a reason)
// if later information shows the review was wrong; the review itself stays in the history.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { citationState, signOffProblem } from "./a37-reg-rules.js";
import { evidenceCountOf, mayRead, requirementOrFail } from "./reg-core-37.js";
export async function signOff(
  actor: { id: string; role: string },
  reviewId: string,
  statement: string,
  now = new Date(),
) {
  const rv =
    (await prisma.requirementReview.findUnique({ where: { id: reviewId } })) ??
    fail(404, "Review not found.");
  const req = await requirementOrFail(rv.requirementId);
  const bad = signOffProblem({
    reviewerId: rv.reviewerId,
    signerId: actor.id,
    signerRole: actor.role,
    outcome: rv.outcome,
    evidenceCount: await evidenceCountOf(rv.requirementId, req.evidenceDocUrl),
    citationState: citationState(
      await prisma.requirementCitation.findMany({
        where: { requirementId: rv.requirementId },
        select: { verifiedAt: true },
        take: 50,
      }),
    ),
    applicability:
      (
        await prisma.requirementApplicability.findUnique({
          where: { requirementId: rv.requirementId },
        })
      )?.status ?? "under_review",
    alreadySigned: !!(await prisma.requirementSignOff.findFirst({
      where: { reviewId, revokedAt: null },
      select: { id: true },
    })),
  });
  if (bad) return fail(bad.startsWith("Only") ? 403 : 400, bad);
  if (statement.trim().length < 10)
    return fail(400, "Write the statement you are signing (10+ characters).");
  const row = await prisma.requirementSignOff.upsert({
    where: { reviewId },
    create: {
      reviewId,
      requirementId: rv.requirementId,
      signedById: actor.id,
      signerRole: actor.role,
      statement: statement.trim(),
      signedAt: now,
    },
    update: {
      signedById: actor.id,
      signerRole: actor.role,
      statement: statement.trim(),
      signedAt: now,
      revokedAt: null,
    },
  });
  await notify(
    rv.reviewerId,
    "Your compliance review was signed off",
    req.requirement.slice(0, 120),
  );
  await audit(
    actor.id,
    "REQUIREMENT_REVIEW_SIGNED_OFF",
    "ComplianceRequirement",
    rv.requirementId,
    { reviewId },
  );
  return row;
}
export async function revoke(
  actor: { id: string; role: string },
  reviewId: string,
  reason: string,
  now = new Date(),
) {
  if (!["PRINCIPAL", "SUPER_ADMIN", "QA_OFFICER"].includes(actor.role))
    return fail(403, "Not allowed.");
  if (reason.trim().length < 10)
    return fail(400, "Say why the sign-off is being withdrawn (10+ characters).");
  const s = await prisma.requirementSignOff.updateMany({
    where: { reviewId, revokedAt: null },
    data: { revokedAt: now },
  });
  if (!s.count) return fail(404, "No active sign-off for that review.");
  const rv = await prisma.requirementReview.findUniqueOrThrow({ where: { id: reviewId } });
  await prisma.complianceRequirement.update({
    where: { id: rv.requirementId },
    data: { status: "in_progress" },
  });
  await audit(actor.id, "REQUIREMENT_SIGNOFF_REVOKED", "ComplianceRequirement", rv.requirementId, {
    reviewId,
    reason,
  });
  return { revoked: true };
}
export async function pending(actor: { id: string; role: string }) {
  if (!["PRINCIPAL", "SUPER_ADMIN", "QA_OFFICER"].includes(actor.role))
    return fail(403, "Not allowed.");
  const rs = await prisma.requirementReview.findMany({
      where: { outcome: { not: "issue_found" } },
      orderBy: { reviewedAt: "desc" },
      take: 300,
    }),
    signed = new Set(
      (
        await prisma.requirementSignOff.findMany({
          where: { reviewId: { in: rs.map((r) => r.id) }, revokedAt: null },
          select: { reviewId: true },
        })
      ).map((s) => s.reviewId),
    );
  return rs.filter((r) => !signed.has(r.id) && r.reviewerId !== actor.id).slice(0, 100);
}
export async function list(actor: { role: string }, requirementId: string) {
  if (!mayRead(actor.role)) return fail(403, "Not allowed.");
  return prisma.requirementSignOff.findMany({
    where: { requirementId },
    orderBy: { signedAt: "desc" },
    take: 50,
  });
}
