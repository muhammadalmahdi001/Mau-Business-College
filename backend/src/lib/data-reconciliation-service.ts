// A38 GOV016 — data reconciliation workflows. Compares related tables that must agree: every learner has a student account and every student account a learner record (and the same for trainers). Each run
// stores the counts and the ids that exist on one side only, so a steward can fix them; re-running shows progress. Pattern follows migration-reconciliation-service.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { reconcile } from "./a38-prv-rules.js";
const RUN = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "QA_OFFICER"];
const CHECKS: Record<
  string,
  () => Promise<{ left: string[]; right: string[]; leftName: string; rightName: string }>
> = {
  student_accounts: async () => ({
    leftName: "student records",
    rightName: "accounts with the student role",
    left: (await prisma.student.findMany({ select: { userId: true }, take: 50_000 })).map(
      (s) => s.userId,
    ),
    right: (
      await prisma.user.findMany({
        where: { role: "STUDENT" as never },
        select: { id: true },
        take: 50_000,
      })
    ).map((u) => u.id),
  }),
  trainer_accounts: async () => ({
    leftName: "trainer records",
    rightName: "accounts with the trainer role",
    left: (await prisma.trainer.findMany({ select: { userId: true }, take: 20_000 })).map(
      (s) => s.userId,
    ),
    right: (
      await prisma.user.findMany({
        where: { role: "TRAINER" as never },
        select: { id: true },
        take: 20_000,
      })
    ).map((u) => u.id),
  }),
  course_units: async () => ({
    leftName: "courses",
    rightName: "units that have a course",
    left: (await prisma.course.findMany({ select: { id: true, unitId: true }, take: 50_000 })).map(
      (c) => c.unitId,
    ),
    right: (await prisma.unit.findMany({ select: { id: true }, take: 50_000 })).map((u) => u.id),
  }),
};
export const kinds = () => Object.keys(CHECKS);
export async function run(actor: { id: string; role: string }, kind: string) {
  if (!RUN.includes(actor.role)) return fail(403, "Not allowed.");
  const c = CHECKS[kind];
  if (!c) return fail(400, `Checks: ${kinds().join(", ")}.`);
  const d = await c(),
    diff = reconcile([...new Set(d.left)], [...new Set(d.right)]),
    status = diff.onlyLeft.length || diff.onlyRight.length ? "mismatch" : "match";
  const row = await prisma.dataReconciliationRun.create({
    data: {
      kind,
      leftCount: new Set(d.left).size,
      rightCount: new Set(d.right).size,
      mismatches: {
        [`onlyIn_${d.leftName}`]: diff.onlyLeft.slice(0, 100),
        [`onlyIn_${d.rightName}`]: diff.onlyRight.slice(0, 100),
        totals: { left: diff.onlyLeft.length, right: diff.onlyRight.length },
      } as never,
      status,
      runById: actor.id,
    },
  });
  await audit(actor.id, "DATA_RECONCILIATION_RUN", "DataReconciliationRun", row.id, {
    kind,
    status,
  });
  return row;
}
export async function history(actor: { role: string }, kind?: string) {
  if (!RUN.includes(actor.role) && actor.role !== "AUDITOR") return fail(403, "Not allowed.");
  const rows = await prisma.dataReconciliationRun.findMany({
    where: kind ? { kind } : {},
    orderBy: { createdAt: "desc" },
    take: 50,
  });
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    status: r.status,
    left: r.leftCount,
    right: r.rightCount,
    at: r.createdAt,
  }));
}
export async function latest(actor: { role: string }) {
  const out = [];
  for (const k of kinds()) {
    const r = await prisma.dataReconciliationRun.findFirst({
      where: { kind: k },
      orderBy: { createdAt: "desc" },
    });
    out.push({ kind: k, status: r?.status ?? "never run", at: r?.createdAt ?? null });
  }
  return RUN.includes(actor.role) || actor.role === "AUDITOR" ? out : fail(403, "Not allowed.");
}
