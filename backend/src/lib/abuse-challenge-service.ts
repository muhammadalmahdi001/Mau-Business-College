// A37 IAM028 — CAPTCHA-equivalent abuse protection: a proof-of-work challenge (no third-party service, no tracking). After 3 failed sign-ins for an e-mail or network in 15 minutes the
// login answers 429 {challengeRequired, challenge}; the sign-in page finds a nonce solution (SHA-256 with N leading zero bits, ~0.1–2 s on a phone) and retries with it. Difficulty
// rises with further failures. Switch: setting `iam.abuseChallenge` (default off).
import { prisma } from "./prisma.js";
import { audit, fail, settingOn } from "./a35-kit.js";
import {
  challengeRequired,
  newToken,
  POW_TTL_MS,
  powDifficulty,
  powProblem,
} from "./a37-iam-rules.js";
const key = (email: string, ip?: string) => `${email.trim().toLowerCase()}|${ip ?? ""}`;
export const enabled = () => settingOn("iam.abuseChallenge");
export async function recentFailures(email: string, now = new Date()) {
  return prisma.failedLoginAttempt
    .count({
      where: {
        email: { equals: email.trim(), mode: "insensitive" },
        attemptedAt: { gt: new Date(now.getTime() - 15 * 60_000) },
      },
    })
    .catch(() => 0);
}
/** Called by the login route before the password is checked. Returns the challenge to send back, or null when none is needed. */
export async function gate(
  email: string,
  ip: string | undefined,
  answer: { id?: string; solution?: string } | undefined,
  now = new Date(),
) {
  const on = await enabled(),
    n = await recentFailures(email, now);
  if (!challengeRequired({ recentFailures: n, enabled: on })) return null;
  if (answer?.id && answer.solution) {
    const c = await prisma.abuseChallenge.findUnique({ where: { id: answer.id } });
    if (c && c.subject === key(email, ip)) {
      const bad = powProblem(c, answer.solution, now);
      if (!bad) {
        await prisma.abuseChallenge.update({ where: { id: c.id }, data: { solvedAt: now } });
        return null;
      }
    }
  }
  const c = await prisma.abuseChallenge.create({
    data: {
      subject: key(email, ip),
      nonce: newToken().slice(0, 24),
      difficulty: powDifficulty(n),
      expiresAt: new Date(now.getTime() + POW_TTL_MS),
    },
  });
  await audit(null, "ABUSE_CHALLENGE_ISSUED", "AbuseChallenge", c.id, { failures: n });
  return {
    challengeRequired: true,
    challenge: { id: c.id, nonce: c.nonce, difficulty: c.difficulty },
    message:
      "Too many failed attempts. Your browser must solve a short puzzle before you can try again.",
  };
}
export async function purge(now = new Date()) {
  return (
    await prisma.abuseChallenge.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - 86_400_000) } },
    })
  ).count;
}
export const setEnabled = async (actor: { id: string; role: string }, on: boolean) =>
  ["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)
    ? (await import("./a35-kit.js")).setSetting("iam.abuseChallenge", on, actor.id)
    : fail(403, "Not allowed.");
