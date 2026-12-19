// A37 SIM028 — simulation integration failure alerts. Every 10 minutes the sweep reads the lab integration's health: rejected webhooks, outbox backlog and age, failed launches, labs failing their
// health check, abandoned visits, overdue learner problem reports and portal/lab drift. Each condition becomes one alert per 30-minute window, ICT is notified, and alerts are acknowledged in the
// support console. Rules decide severity; nothing here talks to the lab itself (health checks are recorded by the ICT-lab service).
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { alertWindow, failureOverdue, labAlerts, type LabSignals } from "./a37-sim-rules.js";
const READ = ["ICT_ADMIN", "SUPER_ADMIN", "QA_OFFICER", "AUDITOR"];
export async function signals(now = new Date()): Promise<LabSignals> {
  const hour = new Date(now.getTime() - 3_600_000),
    pend = await prisma.integrationEvent.findMany({
      where: { direction: "PORTAL_TO_VBL", status: { in: ["PENDING", "FAILED"] } },
      select: { createdAt: true },
      orderBy: { createdAt: "asc" },
      take: 500,
    });
  const open = await prisma.labFailureReport.findMany({
      where: { status: { not: "resolved" } },
      select: { priority: true, status: true, createdAt: true },
      take: 500,
    }),
    labs = await prisma.virtualLab.findMany({
      where: { enabled: true, lastHealthOk: false },
      select: { code: true },
      take: 20,
    });
  return {
    webhookFailures1h: await prisma.integrationEvent.count({
      where: {
        direction: "VBL_TO_PORTAL",
        status: { in: ["FAILED", "DEAD_LETTER"] },
        createdAt: { gt: hour },
      },
    }),
    outboxPending: pend.length,
    oldestOutboxMin: pend[0]
      ? Math.floor((now.getTime() - pend[0].createdAt.getTime()) / 60_000)
      : 0,
    ssoFailures1h: await prisma.labLaunch.count({
      where: { status: "failed", issuedAt: { gt: hour } },
    }),
    labsDown: labs.map((l) => l.code),
    staleLaunches: await prisma.labLaunch.count({
      where: {
        status: { in: ["issued", "opened"] },
        issuedAt: { lt: new Date(now.getTime() - 86_400_000) },
      },
    }),
    openFailuresOverdue: open.filter((r) => failureOverdue(r, now)).length,
    reconcileDrift: await prisma.integrationEvent.count({
      where: { status: "DEAD_LETTER", createdAt: { gt: new Date(now.getTime() - 86_400_000) } },
    }),
  };
}
export async function sweep(now = new Date()) {
  const alerts = labAlerts(await signals(now), alertWindow(now));
  let created = 0;
  for (const a of alerts) {
    const r = await prisma.labIntegrationAlert.createMany({
      data: [{ kind: a.kind, severity: a.severity, dedupeKey: a.key, detail: a.detail }],
      skipDuplicates: true,
    });
    if (r.count) {
      created++;
      for (const u of await activeUsersWithRole("ICT_ADMIN", 5))
        await notify(u, `Lab integration alert: ${a.kind.replace(/_/g, " ")}`, a.detail);
    }
  }
  return { signals: alerts.length, created };
}
export const alertOnLaunchFailure = async (labCode: string) => {
  await prisma.labIntegrationAlert
    .createMany({
      data: [
        {
          kind: "sso_failures",
          severity: "high",
          dedupeKey: `launchfail:${labCode}:${alertWindow(new Date(), 10)}`,
          detail: `A learner could not launch the ${labCode} lab`,
        },
      ],
      skipDuplicates: true,
    })
    .catch(() => undefined);
};
export const list = async (actor: { role: string }, status = "open") =>
  READ.includes(actor.role)
    ? prisma.labIntegrationAlert.findMany({
        where: status === "all" ? {} : { status },
        orderBy: { createdAt: "desc" },
        take: 200,
      })
    : fail(403, "Not allowed.");
export async function acknowledge(actor: { id: string; role: string }, id: string) {
  if (!["ICT_ADMIN", "SUPER_ADMIN"].includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.labIntegrationAlert.updateMany({
    where: { id, status: "open" },
    data: { status: "acknowledged", ackedById: actor.id },
  });
  if (!r.count) return fail(404, "No such open alert.");
  await audit(actor.id, "LAB_ALERT_ACKED", "LabIntegrationAlert", id);
  return { id, status: "acknowledged" };
}
let timer: NodeJS.Timeout | null = null;
export const startLabAlerts = () => {
  if (timer) return;
  timer = setInterval(() => void sweep().catch(() => undefined), 10 * 60_000);
  timer.unref();
};
export const stopLabAlerts = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
