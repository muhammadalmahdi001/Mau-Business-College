// A37 SEC057 — security monitoring and alerting. Every 5 minutes the sweep reads the last 15 minutes of security signals (failed sign-ins by network and by account, lockouts, wrong two-step
// codes, privileged sign-ins outside working hours or from a new device, abuse blocks, CSP spikes, a broken audit-log chain), turns them into alerts (one per signal per 15-minute window)
// and notifies ICT administrators. Alerts are listed, acknowledged and closed by administrators.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { institutionZone } from "./institution-time-service.js";
import { offsetMinutes } from "./a38-lms-rules.js";
import { alertsFrom, isOffHours, windowKey, type SecSignals } from "./a37-sec-rules.js";
import { isPrivilegedRole } from "./a37-iam-rules.js";
import { ADMIN_ROLES } from "./sec-config-core.js";
const WIN = 15 * 60_000;
export async function collect(now = new Date()): Promise<SecSignals> {
  const since = new Date(now.getTime() - WIN),
    failed = await prisma.failedLoginAttempt.findMany({
      where: { attemptedAt: { gt: since } },
      select: { email: true, ipAddress: true, reason: true },
      take: 20_000,
    });
  const byIp: Record<string, number> = {},
    byEmail: Record<string, number> = {};
  let lockouts = 0;
  for (const f of failed) {
    if (f.reason === "locked") {
      lockouts++;
      continue;
    }
    if (f.ipAddress) byIp[f.ipAddress] = (byIp[f.ipAddress] ?? 0) + 1;
    byEmail[f.email.toLowerCase()] = (byEmail[f.email.toLowerCase()] ?? 0) + 1;
  }
  const mfa = await prisma.mfaChallenge.aggregate({
    where: { createdAt: { gt: since } },
    _sum: { attempts: true },
  });
  const priv = await prisma.user.findMany({
      where: { lastLoginAt: { gt: since }, isActive: true },
      select: { id: true, email: true, role: true, lastLoginAt: true },
      take: 500,
    }),
    privs = priv.filter((u) => isPrivilegedRole(u.role));
  const tzHours = offsetMinutes(now, await institutionZone()) / 60; // A38 LMS036: the institution's own zone, not a fixed +3
  const off = privs
    .filter((u) => u.lastLoginAt && isOffHours(u.lastLoginAt, tzHours))
    .map((u) => u.email);
  const nd: string[] = [];
  for (const u of privs) {
    const s = await prisma.userSession.findFirst({
      where: { userId: u.id, createdAt: { gt: since } },
      orderBy: { createdAt: "desc" },
      select: { deviceLabel: true },
    });
    if (
      s?.deviceLabel &&
      !(await prisma.userSession.findFirst({
        where: { userId: u.id, deviceLabel: s.deviceLabel, createdAt: { lte: since } },
        select: { id: true },
      }))
    )
      nd.push(u.email);
  }
  const chain = (await prisma.auditSeal.findFirst({
    orderBy: { seq: "desc" },
    select: { id: true },
  }))
    ? await (
        await import("./audit-log-seal-service.js")
      )
        .verifyAuditChain({ id: "system", role: "SUPER_ADMIN" }, { last: 5 })
        .then((r) => !r.ok)
        .catch(() => false)
    : false;
  return {
    failedByIp: byIp,
    failedByEmail: byEmail,
    lockouts,
    mfaFailures: mfa._sum.attempts ?? 0,
    privilegedLoginsOffHours: off,
    newDevicePrivileged: nd,
    abuseBlocks: await prisma.apiAbuseEvent.count({
      where: { kind: "blocked", createdAt: { gt: since } },
    }),
    cspViolations: await prisma.cspReport.count({ where: { createdAt: { gt: since } } }),
    auditChainBroken: chain,
  };
}
export async function sweep(now = new Date()) {
  const alerts = alertsFrom(await collect(now), windowKey(now));
  let created = 0;
  for (const a of alerts) {
    const r = await prisma.securityAlert.createMany({
      data: [{ kind: a.kind, severity: a.severity, dedupeKey: a.key, detail: a.detail }],
      skipDuplicates: true,
    });
    if (r.count) {
      created++;
      if (a.severity !== "low")
        for (const id of await activeUsersWithRole("ICT_ADMIN", 5))
          await notify(id, `Security alert: ${a.kind.replace(/_/g, " ")}`, a.detail);
    }
  }
  return { signals: alerts.length, created };
}
export async function list(actor: { role: string }, status = "open") {
  return [...ADMIN_ROLES, "AUDITOR"].includes(actor.role)
    ? prisma.securityAlert.findMany({
        where: status === "all" ? {} : { status },
        orderBy: [{ createdAt: "desc" }],
        take: 200,
      })
    : fail(403, "Not allowed.");
}
export async function acknowledge(
  actor: { id: string; role: string },
  id: string,
  close: boolean,
  now = new Date(),
) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.securityAlert.updateMany({
    where: { id, status: close ? { in: ["open", "acknowledged"] } : "open" },
    data: { status: close ? "closed" : "acknowledged", ackedById: actor.id, ackedAt: now },
  });
  if (!r.count) return fail(404, "No such open alert.");
  await audit(actor.id, close ? "SEC_ALERT_CLOSED" : "SEC_ALERT_ACKED", "SecurityAlert", id);
  return { id, status: close ? "closed" : "acknowledged" };
}
let timer: NodeJS.Timeout | null = null;
export const startMonitoring = () => {
  if (timer || process.env.SEC_MONITOR_ENABLED === "false") return;
  timer = setInterval(() => void sweep().catch(() => undefined), 5 * 60_000);
  timer.unref();
};
export const stopMonitoring = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
