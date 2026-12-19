// A36 IAM021 — concurrent-session limits. Every sign-in opens a session row; when a person already has the allowed number, the least recently used ones are ended (their tokens stop working at the next request). ICT sets the limit (1–20); people see how many devices are signed in.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { DEFAULT_MAX_SESSIONS, maxSessionsProblem } from "./a36-iam-rules.js";
import { readSetting, writeSetting } from "./iam-signin-core.js";
export async function sessionLimit() {
  return { maxSessions: await readSetting<number>("iam.maxSessions", DEFAULT_MAX_SESSIONS) };
}
export async function setSessionLimit(actor: { id: string; role: string }, n: number) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role))
    return fail(403, "Only the ICT office can change this.");
  const bad = maxSessionsProblem(n);
  if (bad) return fail(400, bad);
  await writeSetting("iam.maxSessions", n, actor.id);
  await audit(actor.id, "IAM_SESSION_LIMIT", "SystemSetting", "iam.maxSessions", { n });
  return { maxSessions: n };
}
export async function liveSessionCount(userId: string, now = new Date()) {
  return prisma.userSession.count({ where: { userId, revokedAt: null, expiresAt: { gt: now } } });
}
export async function usageSummary(actor: { role: string }, now = new Date()) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"].includes(actor.role))
    return fail(403, "Not allowed.");
  const g = await prisma.userSession.groupBy({
    by: ["userId"],
    where: { revokedAt: null, expiresAt: { gt: now } },
    _count: { _all: true },
    orderBy: { _count: { userId: "desc" } },
    take: 20,
  });
  const max = (await sessionLimit()).maxSessions;
  return {
    maxSessions: max,
    atLimit: g.filter((x) => x._count._all >= max).length,
    top: g.map((x) => ({ userId: x.userId, sessions: x._count._all })),
  };
}
