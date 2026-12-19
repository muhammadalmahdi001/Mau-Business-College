// A19 (ADM031) — database side of the user access review. Rules: access-review-rules.ts.
// "Deactivate" does what PATCH /users/:id/status does (inactive + sessionsValidFrom so live tokens stop working) and is audit-logged.
import { prisma } from "./prisma.js";
import { invalidateAccountState } from "../middleware/session-guard.js";
import {
  DEFAULT_STALE_DAYS,
  STAFF_ROLES,
  daysInactive,
  decisionProblem,
  flagsFor,
  mayReview,
  summarise,
  type ReviewRow,
} from "./access-review-rules.js";

export class AccessReviewError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}
type Who = { id: string; role: string };

export async function listForReview(
  actor: Who,
  opts: { staleDays?: number; onlyFlagged?: boolean } = {},
) {
  if (!mayReview(actor.role))
    throw new AccessReviewError(
      "Only a super administrator or ICT administrator can run an access review.",
      403,
      "FORBIDDEN",
    );
  const now = new Date();
  const staleDays = Math.min(365, Math.max(14, Math.floor(opts.staleDays ?? DEFAULT_STALE_DAYS)));
  const users = await prisma.user.findMany({
    where: { role: { in: [...STAFF_ROLES] as never[] } },
    orderBy: [{ lastLoginAt: "asc" }, { email: "asc" }],
    take: 5000,
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
      mfaEnabled: true,
    },
  });
  const decisions = await prisma.accessReviewDecision.findMany({
    where: { subjectUserId: { in: users.map((u) => u.id) } },
    orderBy: { createdAt: "desc" },
    take: 20_000,
    select: { subjectUserId: true, decision: true, createdAt: true },
  });
  const latest = new Map<string, { decision: string; createdAt: Date }>();
  for (const d of decisions) if (!latest.has(d.subjectUserId)) latest.set(d.subjectUserId, d);
  const rows: ReviewRow[] = users.map((u) => {
    const l = latest.get(u.id);
    return {
      ...u,
      daysInactive: daysInactive(u, now),
      flags: flagsFor(u, now, l?.createdAt ?? null, staleDays),
      lastReviewAt: l?.createdAt ?? null,
      lastDecision: l?.decision ?? null,
    };
  });
  const shown = opts.onlyFlagged ? rows.filter((r) => r.flags.length > 0) : rows;
  return { staleDays, summary: summarise(rows), rows: shown };
}

export async function recordDecision(
  actor: Who,
  subjectId: string,
  decision: string,
  note: string,
) {
  const subject = await prisma.user.findUnique({
    where: { id: subjectId },
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });
  if (!subject) throw new AccessReviewError("That account was not found.", 404, "NOT_FOUND");
  const lastActiveSuperAdmin =
    subject.role === "SUPER_ADMIN" &&
    subject.isActive &&
    (await prisma.user.count({
      where: { role: "SUPER_ADMIN", isActive: true, id: { not: subject.id } },
    })) === 0;
  const problem = decisionProblem({
    reviewerId: actor.id,
    reviewerRole: actor.role,
    subjectId: subject.id,
    subjectRole: subject.role,
    subjectActive: subject.isActive,
    decision,
    note,
    lastActiveSuperAdmin,
  });
  if (problem)
    throw new AccessReviewError(
      problem,
      problem.startsWith("Only a super") || problem.startsWith("You cannot") ? 403 : 400,
      "REJECTED",
    );
  const idle = daysInactive(subject, new Date());
  const trimmed = note.trim() || null;
  const [saved] = await prisma.$transaction([
    prisma.accessReviewDecision.create({
      data: {
        subjectUserId: subject.id,
        reviewerId: actor.id,
        decision,
        roleAtReview: subject.role,
        daysInactive: idle,
        note: trimmed,
      },
    }),
    ...(decision === "deactivate"
      ? [
          prisma.user.update({
            where: { id: subject.id },
            data: { isActive: false, sessionsValidFrom: new Date() },
          }),
        ]
      : []),
    prisma.auditLog.create({
      data: {
        userId: actor.id,
        action: decision === "deactivate" ? "ACCESS_REVIEW_DEACTIVATED" : "ACCESS_REVIEW_KEPT",
        entityType: "User",
        entityId: subject.id,
        metadata: { role: subject.role, daysInactive: idle, note: trimmed },
      },
    }),
  ]);
  if (decision === "deactivate") invalidateAccountState(subject.id);
  return {
    id: saved.id,
    decision,
    userId: subject.id,
    isActive: decision === "deactivate" ? false : subject.isActive,
  };
}

export async function decisionHistory(actor: Who, subjectId: string) {
  if (!mayReview(actor.role))
    throw new AccessReviewError(
      "Only a super administrator or ICT administrator can see access reviews.",
      403,
      "FORBIDDEN",
    );
  const rows = await prisma.accessReviewDecision.findMany({
    where: { subjectUserId: subjectId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  const names = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.reviewerId))] } },
    select: { id: true, email: true },
  });
  const by = new Map(names.map((n) => [n.id, n.email]));
  return rows.map((r) => ({
    id: r.id,
    decision: r.decision,
    note: r.note,
    roleAtReview: r.roleAtReview,
    daysInactive: r.daysInactive,
    at: r.createdAt,
    reviewer: by.get(r.reviewerId) ?? "Unknown",
  }));
}
