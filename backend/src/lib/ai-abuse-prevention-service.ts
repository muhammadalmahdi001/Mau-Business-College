// A45 AI073 — AI abuse prevention: each request is checked against recent behaviour (repeated override attempts, the same prompt many times, oversize prompts, bursts); abusers get a temporary block that grows with each strike, and administrators can lift it.
import { prisma } from "./prisma.js";
import { abuseVerdict, blockedNow, abuseMessage, MAX_PROMPT_CHARS } from "./a45-ai-rules.js";
import { fail, audit, notify, mustAdminAi, mustViewAi, type Actor } from "./a45-ai-kit.js";

export async function signals(userId: string, promptChars: number, now = new Date()) {
  const since10 = new Date(now.getTime() - 600_000),
    since5 = new Date(now.getTime() - 300_000),
    since1 = new Date(now.getTime() - 60_000);
  const [safetyBlocks10m, recent5, calls1m, st] = await Promise.all([
    prisma.a45AiCallLog.count({
      where: { userId, createdAt: { gte: since10 }, outcome: "safety" },
    }),
    prisma.a45AiCallLog.count({ where: { userId, createdAt: { gte: since5 } } }),
    prisma.a45AiCallLog.count({ where: { userId, createdAt: { gte: since1 } } }),
    prisma.a45AiAbuseState.findUnique({ where: { userId } }),
  ]);
  return {
    safetyBlocks10m,
    repeats5m: recent5,
    promptChars,
    calls1m,
    strikes: st?.strikes ?? 0,
    state: st,
  };
}
/** Before a call: is the user blocked now, or does this request tip them over? */
export async function check(
  userId: string,
  promptChars: number,
  now = new Date(),
): Promise<{ allowed: boolean; rule: string; message?: string }> {
  try {
    const s = await signals(userId, promptChars, now);
    if (blockedNow(s.state?.blockedUntil, now))
      return {
        allowed: false,
        rule: "abuse_block_active",
        message: abuseMessage(s.state!.blockedUntil!, now),
      };
    const v = abuseVerdict(s);
    if (!v.abusive) return { allowed: true, rule: "abuse_clear" };
    const until = new Date(now.getTime() + v.blockMinutes * 60_000);
    await prisma.a45AiAbuseState.upsert({
      where: { userId },
      create: {
        userId,
        strikes: s.strikes + 1,
        blockedUntil: until,
        lastReason: v.reasons.join("; ").slice(0, 300),
        lastStrikeAt: now,
      },
      update: {
        strikes: s.strikes + 1,
        blockedUntil: until,
        lastReason: v.reasons.join("; ").slice(0, 300),
        lastStrikeAt: now,
        updatedAt: now,
      },
    });
    await notify(userId, "AI help paused", abuseMessage(until, now)).catch(() => undefined);
    return { allowed: false, rule: "abuse_new_block", message: abuseMessage(until, now) };
  } catch {
    return { allowed: true, rule: "abuse_check_unavailable" };
  }
}
export const tooLong = (chars: number) => chars > MAX_PROMPT_CHARS;
export async function blocked(actor: Actor, now = new Date()) {
  mustViewAi(actor);
  return prisma.a45AiAbuseState.findMany({
    where: { blockedUntil: { gt: now } },
    orderBy: { blockedUntil: "desc" },
    take: 200,
  });
}
export async function lift(actor: Actor, userId: string, resetStrikes = false) {
  mustAdminAi(actor);
  const st = await prisma.a45AiAbuseState.findUnique({ where: { userId } });
  if (!st) return fail(404, "That user has no abuse record.");
  if (!blockedNow(st.blockedUntil, new Date()) && !resetStrikes)
    return fail(409, "That user is not blocked.");
  const r = await prisma.a45AiAbuseState.update({
    where: { userId },
    data: { blockedUntil: null, ...(resetStrikes ? { strikes: 0 } : {}), updatedAt: new Date() },
  });
  await audit(actor.id, "ai.abuse.lift", "A45AiAbuseState", r.id, { userId, resetStrikes });
  await notify(
    userId,
    "AI help is available again",
    "An administrator lifted the pause on your AI help.",
  ).catch(() => undefined);
  return r;
}
export async function myStatus(actor: Actor, now = new Date()) {
  const st = await prisma.a45AiAbuseState.findUnique({ where: { userId: actor.id } });
  return blockedNow(st?.blockedUntil, now)
    ? { blocked: true, until: st!.blockedUntil, message: abuseMessage(st!.blockedUntil!, now) }
    : { blocked: false };
}
