// A35 EXT001 — external examiner account provisioning: the examination office creates the account (no password is ever chosen for them); the examiner gets a 72-hour set-password link, must change it at first login, and cannot use the workspace until an appointment is accepted. Duplicate emails and staff accounts are refused.
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "./prisma.js";
import { mayManageExaminers } from "./examiner-rules.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
export const SETUP_TTL_HOURS = 72;

export async function provisionExaminer(
  actor: Actor,
  input: { email: string; fullName: string; institution?: string | null },
) {
  if (!mayManageExaminers(actor.role))
    fail(
      403,
      "Only the examination office, registrar or quality office can create examiner accounts.",
    );
  const email = input.email.trim().toLowerCase();
  if (input.fullName.trim().length < 3) fail(400, "Give the examiner's full name.");
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, role: true },
  });
  if (existing)
    fail(
      409,
      existing.role === "EXTERNAL_EXAMINER"
        ? "This examiner already has an account. Appoint them instead."
        : "This email belongs to another account type, so it can't also be an examiner.",
    );
  const user = await prisma.user.create({
    data: {
      email,
      role: "EXTERNAL_EXAMINER",
      passwordHash: await bcrypt.hash(randomBytes(24).toString("hex"), 10),
      mustChangePassword: true,
    },
  });
  const token = randomBytes(32).toString("base64url");
  await prisma.passwordResetToken.create({
    data: {
      userId: user.id,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + SETUP_TTL_HOURS * 3_600_000),
    },
  });
  await prisma.examinerAppointmentMeta.deleteMany({
    where: { assignmentId: `profile:${user.id}` },
  });
  await prisma.examinerAppointmentMeta.create({
    data: {
      assignmentId: `profile:${user.id}`,
      idReference: JSON.stringify({
        fullName: input.fullName.trim(),
        institution: input.institution?.trim() || null,
      }),
    },
  });
  await audit(actor.id, "EXAMINER_ACCOUNT_CREATED", "User", user.id, { email });
  return {
    userId: user.id,
    email,
    setupToken: token,
    setupLinkPath: `/reset-password?token=${token}`,
    expiresInHours: SETUP_TTL_HOURS,
    note: "Give this link to the examiner once. It can't be shown again.",
  };
}
export async function listExaminers(actor: Actor) {
  if (
    !mayManageExaminers(actor.role) &&
    !["PRINCIPAL", "AUDITOR", "DEPUTY_PRINCIPAL"].includes(actor.role)
  )
    fail(403, "You can't list examiners.");
  const users = await prisma.user.findMany({
    where: { role: "EXTERNAL_EXAMINER" },
    select: { id: true, email: true, isActive: true, lastLoginAt: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const profiles = await prisma.examinerAppointmentMeta.findMany({
    where: { assignmentId: { in: users.map((u) => `profile:${u.id}`) } },
    select: { assignmentId: true, idReference: true },
  });
  const p = new Map(
    profiles.map((x) => [x.assignmentId.slice(8), x.idReference ? safe(x.idReference) : null]),
  );
  const appts = await prisma.examinerAssignment.groupBy({
    by: ["examinerUserId", "status"],
    where: { examinerUserId: { in: users.map((u) => u.id) } },
    _count: true,
  });
  return users.map((u) => ({
    ...u,
    profile: p.get(u.id) ?? null,
    appointments: appts
      .filter((a) => a.examinerUserId === u.id)
      .map((a) => ({ status: a.status, count: a._count })),
  }));
}
const safe = (s: string) => {
  try {
    return JSON.parse(s) as { fullName: string; institution: string | null };
  } catch {
    return null;
  }
};
/** A fresh link if the first one lapsed; the old links stop working. */
export async function reissueSetupLink(actor: Actor, userId: string) {
  if (!mayManageExaminers(actor.role))
    fail(403, "Only the examination office can reissue setup links.");
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, mustChangePassword: true },
  });
  if (!u || u.role !== "EXTERNAL_EXAMINER") return fail(404, "Examiner not found.");
  if (!u.mustChangePassword)
    fail(409, "This examiner has already set a password. They can use 'forgot password'.");
  await prisma.passwordResetToken.updateMany({
    where: { userId, usedAt: null },
    data: { usedAt: new Date() },
  });
  const token = randomBytes(32).toString("base64url");
  await prisma.passwordResetToken.create({
    data: {
      userId,
      tokenHash: sha256(token),
      expiresAt: new Date(Date.now() + SETUP_TTL_HOURS * 3_600_000),
    },
  });
  await audit(actor.id, "EXAMINER_SETUP_LINK_REISSUED", "User", userId);
  return {
    setupToken: token,
    setupLinkPath: `/reset-password?token=${token}`,
    expiresInHours: SETUP_TTL_HOURS,
  };
}
