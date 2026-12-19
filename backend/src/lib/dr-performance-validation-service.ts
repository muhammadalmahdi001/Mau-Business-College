// A40 PERF039 — disaster-recovery performance validation. Takes a closed DR exercise (A39) and checks its measured recovery time against the service's recovery-time target: pass, tight (under 20% headroom) or fail. The verdict is stored so the trend per service is visible.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { drProblem, drVerdict } from "./a40-perf-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
type Actor = { id: string; role: string };
export async function validate(actor: Actor, exerciseId: string, now = new Date()) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const e = await prisma.drExercise.findUnique({ where: { id: exerciseId } });
  if (!e) return fail(404, "Exercise not found.");
  const bad = drProblem(e);
  if (bad) return fail(409, bad);
  if (!e.service)
    return fail(400, "That exercise names no service, so there is no target to compare with.");
  const t = await prisma.serviceRecoveryTarget.findUnique({ where: { service: e.service } });
  if (!t) return fail(404, `No recovery target is set for ${e.service}.`);
  const v = drVerdict(t.rtoMinutes, e.minutesTaken as number),
    row = await prisma.drPerfValidation.create({
      data: {
        exerciseId,
        service: e.service,
        targetRtoMinutes: t.rtoMinutes,
        minutesTaken: e.minutesTaken as number,
        verdict: v.verdict,
        headroomPct: v.headroomPct,
        validatedById: actor.id,
        validatedAt: now,
      },
    });
  await audit(actor.id, "DR_PERF_VALIDATED", "DrPerfValidation", row.id, { verdict: v.verdict });
  return row;
}
export async function trend(actor: { role: string }, service?: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.drPerfValidation.findMany({
    where: service ? { service } : {},
    orderBy: { validatedAt: "desc" },
    take: 100,
  });
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(r.service, [...(by.get(r.service) ?? []), r]);
  return {
    services: [...by.entries()].map(([s, list]) => ({
      service: s,
      latest: list[0].verdict,
      latestMinutes: list[0].minutesTaken,
      targetMinutes: list[0].targetRtoMinutes,
      tests: list.length,
      failures: list.filter((x) => x.verdict === "fail").length,
    })),
    rows,
  };
}
