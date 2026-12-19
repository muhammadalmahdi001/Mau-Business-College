// A40 DASH008 — external examiner dashboard. Strictly the examiner's own appointments: active assignments and their validity, samples drawn, report status, discrepancies they raised and the institution's replies pending.
import { prisma } from "./prisma.js";
import { block, gate, safe, type Actor } from "./role-dashboard-kit.js";
export async function summary(actor: Actor, now = new Date()) {
  gate("external-examiner", actor);
  const own = actor.role === "EXTERNAL_EXAMINER",
    who = own ? { examinerUserId: actor.id } : {};
  const [assignments, samples, reports, discrepancies] = await Promise.all([
    safe(
      prisma.examinerAssignment.findMany({
        where: { ...who, status: { in: ["invited", "active"] }, revokedAt: null },
        orderBy: { validTo: "asc" },
        take: 30,
      }),
      [],
    ),
    safe(prisma.examinerSample.count({ where: who }), 0),
    safe(
      prisma.examinerReport.findMany({ where: who, orderBy: { updatedAt: "asc" }, take: 30 }),
      [],
    ),
    safe(
      prisma.examinerDiscrepancy.findMany({
        where: { ...who, status: "open" },
        orderBy: { createdAt: "asc" },
        take: 30,
      }),
      [],
    ),
  ]);
  const expiring = assignments.filter((a) => a.validTo.getTime() - now.getTime() < 30 * 86_400_000),
    drafts = reports.filter((r) => r.status === "draft");
  return {
    role: "external-examiner",
    generatedAt: now,
    blocks: [
      block(
        "Active or invited appointments",
        assignments.length,
        assignments.map((a) => ({
          id: a.id,
          title: `Appointment ending ${a.validTo.toISOString().slice(0, 10)}`,
          at: a.createdAt,
        })),
        now,
      ),
      block(
        "Appointments ending within 30 days",
        expiring.length,
        expiring.map((a) => ({
          id: a.id,
          title: `Ends ${a.validTo.toISOString().slice(0, 10)}`,
          at: a.validTo,
        })),
        now,
      ),
      block("Samples drawn", samples),
      block(
        "Reports still in draft",
        drafts.length,
        drafts.map((r) => ({
          id: r.id,
          title: r.summary.slice(0, 50) || "Draft report",
          at: r.createdAt,
        })),
        now,
      ),
      block(
        "Discrepancies awaiting the institution",
        discrepancies.length,
        discrepancies.map((d) => ({ id: d.id, title: d.detail.slice(0, 60), at: d.createdAt })),
        now,
      ),
    ],
  };
}
