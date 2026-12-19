// A36 IAM031 — archive instead of delete. Archiving deactivates the account, ends its sessions, keeps every record and stores who/why; the last active super admin can't be archived. Restoring reactivates it. The sign-in gate refuses archived accounts with a clear message.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { archiveProblem } from "./a36-iam-rules.js";
import { invalidateAccountState } from "../middleware/session-guard.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"];
export async function archiveAccount(
  actor: { id: string; role: string },
  userId: string,
  reason: string,
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const t = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!t) return fail(404, "Account not found.");
  const bad = archiveProblem({
    actorId: actor.id,
    targetId: userId,
    targetRole: t.role,
    activeSuperAdmins: await prisma.user.count({ where: { role: "SUPER_ADMIN", isActive: true } }),
    alreadyArchived: !!(await prisma.accountArchive.findFirst({
      where: { userId, restoredAt: null },
    })),
    reason,
  });
  if (bad) return fail(400, bad);
  if (t.role === "SUPER_ADMIN" && actor.role !== "SUPER_ADMIN")
    return fail(403, "Only a super admin can archive a super admin.");
  const a = await prisma.accountArchive.create({
    data: { userId, reason: reason.trim(), archivedById: actor.id },
  });
  await prisma.user.update({
    where: { id: userId },
    data: { isActive: false, sessionsValidFrom: now },
  });
  await prisma.userSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: now, revokedReason: "archived" },
  });
  invalidateAccountState(userId);
  await audit(actor.id, "ACCOUNT_ARCHIVED", "User", userId, { reason });
  return a;
}
export async function restoreAccount(
  actor: { id: string; role: string },
  userId: string,
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const a = await prisma.accountArchive.findFirst({
    where: { userId, restoredAt: null },
    orderBy: { archivedAt: "desc" },
  });
  if (!a) return fail(404, "That account isn't archived.");
  await prisma.accountArchive.update({
    where: { id: a.id },
    data: { restoredAt: now, restoredById: actor.id },
  });
  await prisma.user.update({ where: { id: userId }, data: { isActive: true } });
  invalidateAccountState(userId);
  await audit(actor.id, "ACCOUNT_RESTORED", "User", userId);
  return { restored: true };
}
export async function listArchived(actor: { role: string }) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.accountArchive.findMany({
    where: { restoredAt: null },
    orderBy: { archivedAt: "desc" },
    take: 200,
  });
  const us = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, email: true, role: true },
  });
  const m = new Map(us.map((u) => [u.id, u]));
  return rows.map((r) => ({ ...r, email: m.get(r.userId)?.email, role: m.get(r.userId)?.role }));
}
export const isArchived = async (userId: string) =>
  !!(await prisma.accountArchive.findFirst({
    where: { userId, restoredAt: null },
    select: { id: true },
  }));
/** Hook for the old status route: refuse to deactivate the last active super admin. */
export async function guardLastSuperAdmin(targetId: string, deactivating: boolean) {
  if (!deactivating) return;
  const t = await prisma.user.findUnique({
    where: { id: targetId },
    select: { role: true, isActive: true },
  });
  if (
    t?.role === "SUPER_ADMIN" &&
    t.isActive &&
    (await prisma.user.count({ where: { role: "SUPER_ADMIN", isActive: true } })) <= 1
  )
    fail(400, "That is the last active super admin.");
}
