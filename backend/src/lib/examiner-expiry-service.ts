// A35 EXT016 — examiner access expiration: a daily sweep warns the examiner and the office 14 days before an appointment ends (once), and when it ends records the expiry, tells both sides, and clears the examiner's stored samples so nothing lingers. The gate already refuses by date; this makes the end visible, and lets the office see what is about to lapse.
import { prisma } from "./prisma.js";
import { daysLeft, dueForWarning, EXPIRY_WARNING_DAYS, isExpired } from "./a35-ext-rules.js";
import { mayManageExaminers, mayReadModeration } from "./examiner-rules.js";
import { audit, fail, notify } from "./a35-kit.js";

type Actor = { id: string; role: string };
export async function sweepExaminerExpiry(now = new Date()) {
  const rows = await prisma.examinerAssignment.findMany({
    where: {
      status: "active",
      validTo: { lt: new Date(now.getTime() + EXPIRY_WARNING_DAYS * 86_400_000 + 86_400_000) },
    },
    take: 1000,
  });
  const metas = await prisma.examinerAppointmentMeta.findMany({
    where: { assignmentId: { in: rows.map((r) => r.id) } },
  });
  const m = new Map(metas.map((x) => [x.assignmentId, x]));
  let warned = 0,
    expired = 0;
  for (const r of rows) {
    const meta = m.get(r.id) ?? null;
    if (isExpired(r, now) && !meta?.expiredAt) {
      await prisma.examinerAppointmentMeta.upsert({
        where: { assignmentId: r.id },
        create: { assignmentId: r.id, expiredAt: now },
        update: { expiredAt: now },
      });
      await prisma.examinerSample.deleteMany({ where: { assignmentId: r.id } });
      await notify(
        r.examinerUserId,
        "Your examiner appointment has ended",
        "You can no longer open papers. If you still need to report, contact the examination office.",
      );
      await notify(
        r.assignedById,
        "An examiner appointment has expired",
        `Appointment ${r.id.slice(-6)} ended ${r.validTo.toISOString().slice(0, 10)}.`,
      );
      await audit(null, "EXAMINER_APPOINTMENT_EXPIRED", "ExaminerAssignment", r.id);
      expired++;
    } else if (dueForWarning(r, meta?.expiryWarnedAt ?? null, now)) {
      await prisma.examinerAppointmentMeta.upsert({
        where: { assignmentId: r.id },
        create: { assignmentId: r.id, expiryWarnedAt: now },
        update: { expiryWarnedAt: now },
      });
      const d = daysLeft(r.validTo, now);
      await notify(
        r.examinerUserId,
        "Your appointment ends soon",
        `Access ends in ${d} day${d === 1 ? "" : "s"}. Finish your reviews and report.`,
      );
      await notify(
        r.assignedById,
        "An examiner appointment is ending",
        `${d} day(s) left. Extend it if the work isn't finished.`,
      );
      await audit(null, "EXAMINER_EXPIRY_WARNED", "ExaminerAssignment", r.id, { days: d });
      warned++;
    }
  }
  return { checked: rows.length, warned, expired };
}
export async function expiringSoon(actor: Actor, withinDays = 30) {
  if (!mayReadModeration(actor.role)) fail(403, "You can't see this list.");
  const now = new Date();
  const rows = await prisma.examinerAssignment.findMany({
    where: {
      status: "active",
      validTo: { lte: new Date(now.getTime() + withinDays * 86_400_000) },
    },
    orderBy: { validTo: "asc" },
    take: 200,
  });
  return rows.map((r) => ({
    id: r.id,
    examinerUserId: r.examinerUserId,
    validTo: r.validTo,
    daysLeft: daysLeft(r.validTo, now),
    expired: r.validTo < now,
    canExtend: mayManageExaminers(actor.role),
  }));
}
let timer: NodeJS.Timeout | null = null;
export function startExaminerExpirySweep(): boolean {
  if (timer || process.env.EXAMINER_EXPIRY_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepExaminerExpiry().catch((e) => console.error("[examiner-expiry]", e)),
    6 * 3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopExaminerExpirySweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
