// A39 BKP019 — post-recovery data reconciliation. captureCounts() records how many users, learners, trainers, media files and audit entries exist; after a recovery, reconcile() compares the exercise's baseline with the counts now, then runs the A38 data-reconciliation checks (accounts vs records) and stores both on the exercise.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { reconcileCounts } from "./a39-bkp-rules.js";
import * as recon from "./data-reconciliation-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function captureCounts(): Promise<Record<string, number>> {
  const [users, students, trainers, media, audits] = await Promise.all([
    prisma.user.count(),
    prisma.student.count(),
    prisma.trainer.count(),
    prisma.mediaAsset.count(),
    prisma.auditLog.count(),
  ]);
  return { users, students, trainers, mediaAssets: media, auditEntries: audits };
}
export async function reconcile(
  actor: { id: string; role: string },
  exerciseId: string,
  tolerancePct = 0,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const e = await prisma.drExercise.findUnique({ where: { id: exerciseId } });
  if (!e) return fail(404, "No such exercise.");
  if (!e.before) return fail(409, "No baseline was captured for this exercise.");
  const counts = reconcileCounts(
    e.before as Record<string, number>,
    await captureCounts(),
    tolerancePct,
  );
  const checks = [];
  for (const k of recon.kinds()) checks.push(await recon.run(actor, k));
  const result = {
    counts,
    checks,
    ok:
      counts.every((c) => c.ok) &&
      checks.every((c) => (c as { status?: string }).status !== "mismatch"),
  };
  await prisma.drExercise.update({
    where: { id: exerciseId },
    data: { reconciliation: result as never },
  });
  await audit(actor.id, "DR_FAILOVER_CHECK", "DrExercise", exerciseId, { ok: result.ok });
  return result;
}
