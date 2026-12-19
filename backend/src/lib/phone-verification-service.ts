// A36 IAM014 — phone verification where required. A 6-digit code (10 minutes, five tries, five requests an hour, only its keyed hash stored) is sent by SMS to the Kenyan number on the account; entering it marks the number verified. The SMS leaves through the Africa's Talking gateway, which is not available in the sandbox.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  OTP_TTL_MS,
  newOtp,
  normaliseKePhone,
  otpHash,
  otpProblem,
  otpRequestProblem,
} from "./a36-iam-rules.js";
import { sendSmsToUser } from "./sms-gateway-service.js";
import { resolveJwtSecret } from "./jwt-secret.js";
export async function requestPhoneCode(userId: string, now = new Date()) {
  const u =
    (await prisma.user.findUnique({ where: { id: userId }, select: { phone: true } })) ??
    fail(404, "Account not found.");
  const phone = u.phone ? normaliseKePhone(u.phone) : null;
  if (!phone) return fail(400, "Add a valid Kenyan mobile number to your profile first.");
  const done = await prisma.phoneVerification.findFirst({
    where: { userId, phone, verifiedAt: { not: null } },
  });
  if (done) return { alreadyVerified: true };
  const bad = otpRequestProblem(
    await prisma.phoneVerification.count({
      where: { userId, createdAt: { gt: new Date(now.getTime() - 3_600_000) } },
    }),
  );
  if (bad) return fail(429, bad);
  const code = newOtp();
  await prisma.phoneVerification.create({
    data: {
      userId,
      phone,
      codeHash: otpHash(userId, code, resolveJwtSecret()),
      expiresAt: new Date(now.getTime() + OTP_TTL_MS),
    },
  });
  await sendSmsToUser(
    userId,
    {
      title: "Verification code",
      body: `Your MAU Business College verification code is ${code}. It expires in 10 minutes. Never share it.`,
      category: "security",
      priority: "urgent",
    },
    { id: userId, role: "SUPER_ADMIN" },
  );
  return { sent: true, expiresInMinutes: 10, to: phone.slice(0, 7) + "****" + phone.slice(-2) };
}
export async function confirmPhoneCode(userId: string, code: string, now = new Date()) {
  const r = await prisma.phoneVerification.findFirst({
    where: { userId, verifiedAt: null },
    orderBy: { createdAt: "desc" },
  });
  if (!r) return fail(400, "Ask for a code first.");
  const bad = otpProblem(r, now);
  if (bad) return fail(400, bad);
  if (otpHash(userId, code.trim(), resolveJwtSecret()) !== r.codeHash) {
    await prisma.phoneVerification.update({
      where: { id: r.id },
      data: { attempts: { increment: 1 } },
    });
    return fail(400, "That code isn't right.");
  }
  await prisma.phoneVerification.update({ where: { id: r.id }, data: { verifiedAt: now } });
  await audit(userId, "PHONE_VERIFIED", "User", userId);
  return { verified: true, phone: r.phone };
}
export async function phoneStatus(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { phone: true } });
  const p = u?.phone ? normaliseKePhone(u.phone) : null;
  const v = p
    ? await prisma.phoneVerification.findFirst({
        where: { userId, phone: p, verifiedAt: { not: null } },
      })
    : null;
  return { phone: p, verified: !!v, verifiedAt: v?.verifiedAt ?? null };
}
