// A40 RPT020 — security audit report: incidents by severity (open, hours to contain), personal-data incidents with overdue regulator notices, failed sign-ins and privileged actions logged in the period.
import { prisma } from "./prisma.js";
import { securityAudit } from "./a40-rpt-rules.js";
import { produce, type Actor, type Opts } from "./report-kit.js";
const PRIVILEGED = [
  "ROLE_CHANGED",
  "GRADE_OVERRIDE",
  "SETTINGS_CHANGED",
  "USER_DEACTIVATED",
  "PERMISSION_GRANTED",
];
export const generate = (actor: Actor, opts: Opts = {}) =>
  produce(actor, "security-audit", opts, async (range, now) => {
    const [inc, failed, priv] = await Promise.all([
      prisma.securityIncident.findMany({
        where: { detectedAt: { gte: range.from, lte: range.to } },
        select: {
          severity: true,
          status: true,
          detectedAt: true,
          containedAt: true,
          closedAt: true,
          affectsPersonalData: true,
          notifyRegulatorBy: true,
          regulatorNotifiedAt: true,
        },
        take: 5000,
      }),
      prisma.failedLoginAttempt.count({
        where: { attemptedAt: { gte: range.from, lte: range.to } },
      }),
      prisma.auditLog.count({
        where: { createdAt: { gte: range.from, lte: range.to }, action: { in: PRIVILEGED } },
      }),
    ]);
    return securityAudit(inc, failed, priv, now);
  });
