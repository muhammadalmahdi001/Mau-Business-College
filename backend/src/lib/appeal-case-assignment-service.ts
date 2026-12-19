// A40 APL009 — appeal case assignment. The registrar or examination office assigns an appeal to a named reviewer: the conflict check must be clear, the case gets a due date from the active workflow, the appeal moves to "under review", and the reviewer is notified. `mayDecide` is used by the decision routes: once a case is assigned, only that reviewer (or the registrar / super admin) may decide it.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { assertClear } from "./reviewer-conflict-check-service.js";
import { conflictsFor } from "./appeal-conflict-check-kit.js";
import { activeStages } from "./appeal-workflow-config-service.js";
import { REVIEWER_ROLES, reviewDeadline } from "./a40-apl-rules.js";
const ASSIGNERS = ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER", "PRINCIPAL"];
type Actor = { id: string; role: string };
export async function assign(
  actor: Actor,
  appealId: string,
  reviewerUserId: string,
  kind: "case" | "independent" = "case",
  now = new Date(),
) {
  if (!ASSIGNERS.includes(actor.role)) return fail(403, "Not allowed.");
  const a = await prisma.appeal.findUnique({ where: { id: appealId } });
  if (!a) return fail(404, "Appeal not found.");
  if (a.status === "decided") return fail(409, "That appeal is already decided.");
  const reviewer = await prisma.user.findUnique({
    where: { id: reviewerUserId },
    select: { id: true, role: true, isActive: true },
  });
  if (!reviewer?.isActive || !REVIEWER_ROLES.includes(reviewer.role))
    return fail(
      400,
      "Choose an active reviewer (department head, coordinator, examination officer, QA, registrar or deputy principal).",
    );
  await assertClear(appealId, reviewerUserId);
  const c = (await conflictsFor(appealId, reviewerUserId)) ?? { reasons: [] };
  const stages = await activeStages(),
    row = await prisma.$transaction(async (tx) => {
      await tx.appealCase.updateMany({
        where: { appealId, status: "open" },
        data: { status: "reassigned" },
      });
      const created = await tx.appealCase.create({
        data: {
          appealId,
          reviewerUserId,
          kind,
          status: "open",
          conflictCheck: { clear: true, checkedAt: now.toISOString(), reasons: c.reasons } as never,
          assignedById: actor.id,
          assignedAt: now,
          dueAt: reviewDeadline(a.createdAt, stages),
        },
      });
      await tx.appeal.update({ where: { id: appealId }, data: { status: "under_review" } });
      return created;
    });
  await notify(
    reviewerUserId,
    "Appeal assigned to you",
    `Please review appeal ${appealId.slice(-8)} by ${row.dueAt?.toISOString().slice(0, 10) ?? "the deadline"}.`,
  );
  await audit(actor.id, "APPEAL_ASSIGNED", "Appeal", appealId, { reviewerUserId, kind });
  return row;
}
export async function mayDecide(user: Actor, appealId: string) {
  const open = await prisma.appealCase.findFirst({
    where: { appealId, status: "open" },
    orderBy: { assignedAt: "desc" },
  });
  if (!open) return true;
  if (open.reviewerUserId === user.id || ["SUPER_ADMIN", "REGISTRAR"].includes(user.role))
    return true;
  return fail(403, "This appeal is assigned to another reviewer.");
}
export async function close(appealId: string, now = new Date()) {
  const r = await prisma.appealCase.updateMany({
    where: { appealId, status: "open" },
    data: { status: "closed" },
  });
  void now;
  return { closed: r.count };
}
export const mine = (user: Actor) =>
  prisma.appealCase.findMany({
    where: { reviewerUserId: user.id, status: "open" },
    orderBy: { dueAt: "asc" },
    take: 50,
  });
export async function forAppeal(actor: Actor, appealId: string) {
  if (!ASSIGNERS.includes(actor.role) && !["QA_OFFICER", "AUDITOR"].includes(actor.role))
    return fail(403, "Not allowed.");
  return prisma.appealCase.findMany({
    where: { appealId },
    orderBy: { assignedAt: "desc" },
    take: 10,
  });
}
