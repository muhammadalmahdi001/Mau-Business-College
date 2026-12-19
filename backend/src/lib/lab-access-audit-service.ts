// A37 SIM020 — simulation access audit trail. Every lab launch, sign-in assertion, return, results view, report view, evidence export, resync, approval and failure-report view is written to
// LabAccessLog with who, role, which learner and unit, and the network address. Staff (ICT, QA, auditors, principal) can query it by learner, unit, user or action; suspicious patterns
// (bulk viewing/exporting of other learners' records, a learner using a staff-only action) are listed. Learners can see their own access history. Logging never blocks the action it records.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { accessFilterProblem, suspiciousAccess } from "./a37-sim-rules.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR", "PRINCIPAL"];
export async function record(a: {
  userId: string;
  role: string;
  action: string;
  labCode?: string | null;
  unitId?: string | null;
  studentId?: string | null;
  ref?: string | null;
  ip?: string | null;
}) {
  try {
    await prisma.labAccessLog.create({
      data: {
        userId: a.userId,
        role: a.role,
        action: a.action,
        labCode: a.labCode ?? null,
        unitId: a.unitId ?? null,
        studentId: a.studentId ?? null,
        ref: a.ref?.slice(0, 120) ?? null,
        ip: a.ip?.slice(0, 60) ?? null,
      },
    });
  } catch {
    /* an audit write must never break the lab flow */
  }
}
export async function search(
  actor: { role: string },
  f: { userId?: string; studentId?: string; unitId?: string; action?: string; days?: number },
) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const days = f.days ?? 30,
    bad = accessFilterProblem({ days });
  if (bad) return fail(400, bad);
  return prisma.labAccessLog.findMany({
    where: {
      createdAt: { gt: new Date(Date.now() - days * 86_400_000) },
      ...(f.userId ? { userId: f.userId } : {}),
      ...(f.studentId ? { studentId: f.studentId } : {}),
      ...(f.unitId ? { unitId: f.unitId } : {}),
      ...(f.action ? { action: f.action } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
}
export async function mine(actor: { id: string }, days = 60) {
  return prisma.labAccessLog.findMany({
    where: {
      OR: [{ userId: actor.id }, { studentId: actor.id }],
      createdAt: { gt: new Date(Date.now() - days * 86_400_000) },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { action: true, labCode: true, unitId: true, createdAt: true },
  });
}
export async function suspicious(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const logs = await prisma.labAccessLog.findMany({
    where: { createdAt: { gt: new Date(now.getTime() - 86_400_000) } },
    select: { userId: true, role: true, action: true, studentId: true, createdAt: true },
    take: 20_000,
  });
  return suspiciousAccess(
    logs.map((l) => ({
      userId: l.userId,
      role: l.role,
      action: l.action,
      studentId: l.studentId,
      at: l.createdAt,
    })),
    now,
  );
}
