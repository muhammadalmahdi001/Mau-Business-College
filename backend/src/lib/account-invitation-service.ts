// A37 IAM010 — secure registration by invitation. An authorised person invites an e-mail address to a specific role; the link carries a 256-bit token (only its SHA-256
// is stored), lasts 7 days and works once. Accepting sets the person's own password (checked against the password policy), creates the account with the invited role and
// marks the e-mail verified (the link proves control of the mailbox). Privileged roles can only be invited by a super administrator.
import bcrypt from "bcryptjs";
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  acceptProblem,
  hashToken,
  inviteExpiry,
  invitationProblem,
  newToken,
} from "./a37-iam-rules.js";
import { bcryptRounds, validatePassword } from "./password-policy.js";
import { dispatchNotification } from "./notify.js";
export async function invite(
  actor: { id: string; role: string },
  i: { email: string; role: string; note?: string; courseId?: string },
  origin: string,
  now = new Date(),
) {
  const email = i.email.trim().toLowerCase();
  const bad = invitationProblem({
    email,
    role: i.role,
    inviterRole: actor.role,
    accountExists: !!(await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
      select: { id: true },
    })),
    openInvites: await prisma.accountInvitation.count({
      where: { email, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
    }),
  });
  if (bad) return fail(400, bad);
  const token = newToken();
  const row = await prisma.accountInvitation.create({
    data: {
      email,
      role: i.role,
      tokenHash: hashToken(token),
      expiresAt: inviteExpiry(now),
      invitedById: actor.id,
      note: i.note ?? null,
      courseId: i.courseId ?? null,
    },
  });
  await dispatchNotification({
    channel: "email",
    to: email,
    title: "You have been invited to the college portal",
    body: `Open this link within 7 days to choose your password:\n${origin}/accept-invitation?token=${token}\n\nIf you were not expecting this, ignore this e-mail.`,
  }).catch(() => undefined);
  await audit(actor.id, "ACCOUNT_INVITED", "AccountInvitation", row.id, { role: i.role });
  return { id: row.id, email, role: row.role, expiresAt: row.expiresAt };
}
export async function revoke(actor: { id: string; role: string }, id: string, now = new Date()) {
  const inv =
    (await prisma.accountInvitation.findUnique({ where: { id } })) ??
    fail(404, "Invitation not found.");
  if (inv.invitedById !== actor.id && actor.role !== "SUPER_ADMIN")
    return fail(403, "Only the person who sent it, or a super administrator, can withdraw it.");
  await prisma.accountInvitation.update({ where: { id }, data: { revokedAt: now } });
  await audit(actor.id, "ACCOUNT_INVITATION_REVOKED", "AccountInvitation", id);
  return { revoked: true };
}
export const list = async (actor: { id: string; role: string }) =>
  prisma.accountInvitation.findMany({
    where: actor.role === "SUPER_ADMIN" ? {} : { invitedById: actor.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      email: true,
      role: true,
      expiresAt: true,
      acceptedAt: true,
      revokedAt: true,
      createdAt: true,
    },
  });
export async function accept(token: string, password: string, name: string, now = new Date()) {
  const inv = await prisma.accountInvitation.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!inv) return fail(400, "This invitation link is invalid.");
  const bad = acceptProblem(inv, now);
  if (bad) return fail(400, bad);
  const pol = validatePassword(password, { email: inv.email, name });
  if (!pol.ok) return fail(400, pol.problems.join(" "));
  const claimed = await prisma.accountInvitation.updateMany({
    where: { id: inv.id, acceptedAt: null },
    data: { acceptedAt: now },
  });
  if (!claimed.count) return fail(400, "This invitation has already been used.");
  const user = await prisma.user.create({
    data: {
      email: inv.email,
      passwordHash: await bcrypt.hash(password, bcryptRounds()),
      role: inv.role as never,
      isActive: true,
    },
  });
  await prisma.emailVerification.create({
    data: {
      userId: user.id,
      email: inv.email,
      tokenHash: hashToken(`invite:${inv.id}`),
      expiresAt: now,
      usedAt: now,
    },
  });
  await prisma.accountInvitation.update({
    where: { id: inv.id },
    data: { acceptedUserId: user.id },
  });
  await audit(user.id, "ACCOUNT_CREATED_FROM_INVITATION", "User", user.id, {
    invitationId: inv.id,
    role: inv.role,
    invitedBy: inv.invitedById,
  });
  return { created: true, email: inv.email, role: inv.role };
}
