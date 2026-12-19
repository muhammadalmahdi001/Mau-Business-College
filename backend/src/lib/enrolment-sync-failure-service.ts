// A32 ENR030 — failed enrolment syncs (Moodle, VBL) are kept, counted and alerted instead of only logged.
import { prisma } from "./prisma.js";
import { failuresNeedingAlert } from "./enrolment-ops-rules.js";

/** Turns a sync result into a stored failure (or clears earlier ones on success). Safe to call after every sync attempt. */
export async function recordSyncOutcome(
  enrollmentId: string,
  target: string,
  action: string,
  outcome: "synced" | "skipped" | "failed",
  errorMessage?: string,
) {
  try {
    const open = await prisma.enrolmentSyncFailure.findFirst({
      where: { enrollmentId, target, action, status: "open" },
    });
    if (outcome === "failed") {
      if (open)
        return prisma.enrolmentSyncFailure.update({
          where: { id: open.id },
          data: { attempts: { increment: 1 }, errorMessage: errorMessage ?? open.errorMessage },
        });
      return prisma.enrolmentSyncFailure.create({
        data: {
          enrollmentId,
          target,
          action,
          errorMessage: errorMessage ?? "The external system did not accept the change.",
        },
      });
    }
    if (outcome === "synced" && open)
      return prisma.enrolmentSyncFailure.update({
        where: { id: open.id },
        data: { status: "resolved", resolvedAt: new Date() },
      });
  } catch (err) {
    console.error("Could not record sync outcome", enrollmentId, err);
  }
  return null;
}

export async function openFailures() {
  return prisma.enrolmentSyncFailure.findMany({
    where: { status: "open" },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
}

export async function resolveFailure(id: string, actorId: string) {
  const f = await prisma.enrolmentSyncFailure.findUnique({ where: { id } });
  if (!f || f.status !== "open")
    throw Object.assign(new Error("Failure not found or already resolved."), { status: 404 });
  const row = await prisma.enrolmentSyncFailure.update({
    where: { id },
    data: { status: "resolved", resolvedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "ENROLMENT_SYNC_FAILURE_RESOLVED",
      entityType: "EnrolmentSyncFailure",
      entityId: id,
    },
  });
  return row;
}

/** Notifies ICT/registry staff once per failure that has repeated or aged. Run from a job or the admin screen. */
export async function raiseAlerts(now = new Date()) {
  const open = await prisma.enrolmentSyncFailure.findMany({
    where: { status: "open", alertedAt: null },
    take: 500,
  });
  const due = failuresNeedingAlert(open, now);
  if (due.length === 0) return { alerted: 0 };
  const staff = await prisma.user.findMany({
    where: { role: { in: ["ICT_ADMIN", "REGISTRAR", "SUPER_ADMIN"] } },
    select: { id: true },
    take: 50,
  });
  for (const u of staff) {
    await prisma.notification.create({
      data: {
        userId: u.id,
        channel: "in_app",
        title: "Enrolment sync needs attention",
        body: `${due.length} enrolment sync failure(s) have repeated or stayed unrepaired. Open Enrolment operations → Sync.`,
        sentAt: now,
      },
    });
  }
  await prisma.enrolmentSyncFailure.updateMany({
    where: { id: { in: due.map((d) => d.id) } },
    data: { alertedAt: now },
  });
  return { alerted: due.length };
}
