// A36 IAM036 — temporary accounts (visiting examiners, interns, short-course guests). An administrator marks an account temporary with an end date and a reason; people get a warning three days before, the sweep deactivates the account at the end (and the sign-in gate does too, so there is no lag), and the end can be extended up to three times. Privileged roles can't be temporary.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { extendProblem, tempAccountProblem, tempAction } from "./a36-iam-rules.js";
import { invalidateAccountState } from "../middleware/session-guard.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "HR_OFFICER"];
const gate = (a: { role: string }) => {
  if (!ADMINS.includes(a.role)) fail(403, "Not allowed.");
};
export async function markTemporary(
  actor: { id: string; role: string },
  userId: string,
  expiresAt: Date,
  reason: string,
  now = new Date(),
) {
  gate(actor);
  if (reason.trim().length < 5) return fail(400, "Give a reason of at least 5 characters.");
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });
  if (!u) return fail(404, "Account not found.");
  const bad = tempAccountProblem(expiresAt, now, u.role);
  if (bad) return fail(400, bad);
  const t = await prisma.tempAccount.upsert({
    where: { userId },
    create: { userId, expiresAt, reason: reason.trim(), createdById: actor.id },
    update: { expiresAt, reason: reason.trim(), warnedAt: null, expiredAt: null },
  });
  await audit(actor.id, "TEMP_ACCOUNT_SET", "User", userId, { expiresAt });
  return t;
}
export async function extend(
  actor: { id: string; role: string },
  userId: string,
  newEnd: Date,
  now = new Date(),
) {
  gate(actor);
  const t =
    (await prisma.tempAccount.findUnique({ where: { userId } })) ??
    fail(404, "Not a temporary account.");
  const bad = extendProblem(t.extensions, newEnd, t.expiresAt, now);
  if (bad) return fail(400, bad);
  const u = await prisma.tempAccount.update({
    where: { userId },
    data: { expiresAt: newEnd, extensions: { increment: 1 }, warnedAt: null, expiredAt: null },
  });
  if (t.expiredAt) {
    await prisma.user.update({ where: { id: userId }, data: { isActive: true } });
    invalidateAccountState(userId);
  }
  await audit(actor.id, "TEMP_ACCOUNT_EXTENDED", "User", userId, { newEnd });
  return u;
}
export async function makePermanent(actor: { id: string; role: string }, userId: string) {
  gate(actor);
  const r = await prisma.tempAccount.deleteMany({ where: { userId } });
  if (!r.count) return fail(404, "Not a temporary account.");
  await audit(actor.id, "TEMP_ACCOUNT_MADE_PERMANENT", "User", userId);
  return { permanent: true };
}
export async function listTemporary(actor: { role: string }, now = new Date()) {
  gate(actor);
  const rows = await prisma.tempAccount.findMany({ orderBy: { expiresAt: "asc" }, take: 200 });
  const us = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, email: true, role: true, isActive: true },
  });
  const m = new Map(us.map((u) => [u.id, u]));
  return rows.map((r) => ({
    ...r,
    email: m.get(r.userId)?.email,
    role: m.get(r.userId)?.role,
    active: m.get(r.userId)?.isActive,
    daysLeft: Math.ceil((r.expiresAt.getTime() - now.getTime()) / 86_400_000),
  }));
}
export async function sweep(now = new Date()) {
  const rows = await prisma.tempAccount.findMany({
    where: { expiredAt: null, expiresAt: { lte: new Date(now.getTime() + 3 * 86_400_000) } },
    take: 500,
  });
  let warned = 0,
    expired = 0;
  for (const t of rows) {
    const a = tempAction(t, now);
    if (a === "warn") {
      await prisma.tempAccount.update({ where: { userId: t.userId }, data: { warnedAt: now } });
      await notify(
        t.userId,
        "Your temporary account ends soon",
        `Access ends on ${t.expiresAt.toISOString().slice(0, 10)}. Ask the office if you need more time.`,
      );
      await notify(
        t.createdById,
        "A temporary account ends soon",
        `An account you set up ends on ${t.expiresAt.toISOString().slice(0, 10)}.`,
      );
      warned++;
    } else if (a === "expire") {
      await prisma.user.update({
        where: { id: t.userId },
        data: { isActive: false, sessionsValidFrom: now },
      });
      await prisma.tempAccount.update({ where: { userId: t.userId }, data: { expiredAt: now } });
      await prisma.userSession.updateMany({
        where: { userId: t.userId, revokedAt: null },
        data: { revokedAt: now, revokedReason: "temp_expired" },
      });
      invalidateAccountState(t.userId);
      await audit(null, "TEMP_ACCOUNT_EXPIRED", "User", t.userId);
      expired++;
    }
  }
  return { warned, expired };
}
let timer: NodeJS.Timeout | null = null;
export const startTempAccountSweep = () => {
  if (timer) return;
  timer = setInterval(() => void sweep().catch(() => undefined), 3_600_000);
  timer.unref?.();
};
export const stopTempAccountSweep = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
