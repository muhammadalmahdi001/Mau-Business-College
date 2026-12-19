// A37 SEC055 — session timeout configuration. Administrators set the absolute session length (15 min–24 h), a shorter cap for privileged roles and an optional idle timeout (5–480 min).
// iam-signin-core reads the cached values when it opens a session and mints its token (privileged roles get the shorter cap); the session guard ends a session idle past the limit.
import { prisma } from "./prisma.js";
import { fail, audit } from "./a35-kit.js";
import {
  DEFAULT_TIMEOUT,
  idleExpired,
  timeoutProblem,
  ttlMinutesFor,
  type TimeoutCfg,
} from "./a37-sec-rules.js";
import { isPrivilegedRole } from "./a37-iam-rules.js";
import { ADMIN_ROLES, peek, set } from "./sec-config-core.js";
export const config = (): TimeoutCfg => ({
  ...DEFAULT_TIMEOUT,
  ...peek<Partial<TimeoutCfg>>("timeouts", {}),
});
/** Seconds a new session/token lasts for this role. Falls back to the SESSION_TTL_MINUTES variable when no setting exists. */
export function ttlSecondsFor(role: string): number {
  const envM = Number(process.env.SESSION_TTL_MINUTES),
    stored = peek<Partial<TimeoutCfg> | null>("timeouts", null);
  const c = stored
    ? config()
    : {
        ...DEFAULT_TIMEOUT,
        absoluteMinutes:
          Number.isInteger(envM) && envM > 0 ? envM : DEFAULT_TIMEOUT.absoluteMinutes,
      };
  return (
    ttlMinutesFor(
      { ...c, privilegedAbsoluteMinutes: Math.min(c.privilegedAbsoluteMinutes, c.absoluteMinutes) },
      isPrivilegedRole(role),
    ) * 60
  );
}
export async function setConfig(actor: { id: string; role: string }, c: TimeoutCfg) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = timeoutProblem(c);
  if (bad) return fail(400, bad);
  await set("timeouts", c, actor.id);
  await audit(actor.id, "SEC_SESSION_TIMEOUTS", "SystemSetting", "sec37.timeouts", c);
  return c;
}
/** Used by the session guard: true when the session has been idle too long (and ends it). */
export async function idleCheck(sid: string, now = new Date()): Promise<boolean> {
  const idle = config().idleMinutes;
  if (!idle) return false;
  const s = await prisma.userSession.findUnique({
    where: { id: sid },
    select: { lastSeenAt: true, revokedAt: true },
  });
  if (!s || s.revokedAt) return false;
  if (idleExpired(s.lastSeenAt, now, idle)) {
    await prisma.userSession.update({
      where: { id: sid },
      data: { revokedAt: now, revokedReason: "idle_timeout" },
    });
    return true;
  }
  if (now.getTime() - s.lastSeenAt.getTime() > 60_000)
    await prisma.userSession
      .update({ where: { id: sid }, data: { lastSeenAt: now } })
      .catch(() => undefined);
  return false;
}
export const current = (actor: { role: string }) =>
  [...ADMIN_ROLES, "AUDITOR", "PRINCIPAL"].includes(actor.role)
    ? {
        ...config(),
        effectiveOrdinarySeconds: ttlSecondsFor("STUDENT"),
        effectivePrivilegedSeconds: ttlSecondsFor("SUPER_ADMIN"),
      }
    : fail(403, "Not allowed.");
