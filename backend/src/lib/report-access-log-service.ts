// A40 RPT037 — report access logging. Every view, export, emailing and refusal is written with who, role, report and detail; auditors read the log by report or person and `alerts` flags anyone who exported ten or more reports in the last hour.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { ACCESS_ACTIONS, bulkExportAlert } from "./a40-rpt-rules.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"];
export async function logAccess(
  actor: { id: string; role: string },
  key: string,
  action: string,
  detail?: string,
  now = new Date(),
) {
  if (!ACCESS_ACTIONS.includes(action)) return fail(400, `Action: ${ACCESS_ACTIONS.join(", ")}.`);
  return prisma.reportAccessLog.create({
    data: {
      userId: actor.id,
      role: actor.role,
      reportKey: key,
      action,
      detail: detail?.slice(0, 200) ?? null,
      createdAt: now,
    },
  });
}
export async function read(
  actor: { role: string },
  f: { key?: string; userId?: string; days?: number } = {},
  now = new Date(),
) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.reportAccessLog.findMany({
    where: {
      ...(f.key ? { reportKey: f.key } : {}),
      ...(f.userId ? { userId: f.userId } : {}),
      createdAt: { gte: new Date(now.getTime() - Math.min(f.days ?? 30, 365) * 86_400_000) },
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
}
export async function alerts(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const log = await prisma.reportAccessLog.findMany({
    where: { createdAt: { gte: new Date(now.getTime() - 3_600_000) } },
    take: 2000,
  });
  return {
    heavyExporters: bulkExportAlert(log, now),
    denials: log.filter((l) => l.action === "denied").length,
  };
}
