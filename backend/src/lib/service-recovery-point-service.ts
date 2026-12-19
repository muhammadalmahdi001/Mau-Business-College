// A39 BKP012 — recovery point objectives per service. For every service target, takes the newest good backup of the kind that protects it and says whether data loss would stay inside the service's RPO. Tier 1 breaches alert the ICT office (once per sweep).
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { rpoMet, targetProblem } from "./a39-bkp-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
export async function setRpo(
  actor: { id: string; role: string },
  service: string,
  rpoMinutes: number,
  backupKind?: string,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const t = await prisma.serviceRecoveryTarget.findUnique({ where: { service } });
  if (!t) return fail(404, "Add the service with its recovery time first.");
  const bad = targetProblem({ service, tier: t.tier, rtoMinutes: t.rtoMinutes, rpoMinutes });
  if (bad) return fail(400, bad);
  const row = await prisma.serviceRecoveryTarget.update({
    where: { service },
    data: {
      rpoMinutes,
      backupKind: backupKind ?? t.backupKind,
      updatedById: actor.id,
      updatedAt: new Date(),
    },
  });
  await audit(actor.id, "DR_PROCEDURE_SAVED", "ServiceRecoveryTarget", t.id, { rpo: rpoMinutes });
  return row;
}
export async function compliance(actor: { role: string } | null, now = new Date()) {
  if (actor && !READ.includes(actor.role)) return fail(403, "Not allowed.");
  const targets = await prisma.serviceRecoveryTarget.findMany({
    orderBy: [{ tier: "asc" }, { service: "asc" }],
    take: 200,
  });
  return Promise.all(
    targets.map(async (t) => {
      const b = await prisma.backupRun.findFirst({
        where: { kind: t.backupKind, status: "success", expired: false },
        orderBy: { startedAt: "desc" },
      });
      const age = b
        ? Math.round((now.getTime() - (b.finishedAt ?? b.startedAt).getTime()) / 60_000)
        : null;
      return {
        service: t.service,
        tier: t.tier,
        rpoMinutes: t.rpoMinutes,
        newestBackupAgeMinutes: age,
        withinRpo: rpoMet(t.rpoMinutes, age),
      };
    }),
  );
}
export async function alertBreaches(now = new Date()) {
  const rows = (await compliance(null, now)) as {
    service: string;
    tier: number;
    withinRpo: boolean;
    newestBackupAgeMinutes: number | null;
  }[];
  const bad = rows.filter((r) => r.tier === 1 && !r.withinRpo);
  if (bad.length)
    for (const u of await activeUsersWithRole("ICT_ADMIN", 5))
      await notify(
        u,
        "Tier 1 recovery point missed",
        `${bad.map((b) => b.service).join(", ")} would lose more data than allowed.`,
      );
  return { breaches: bad.length };
}
