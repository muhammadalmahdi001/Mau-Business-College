// A38 PRV011 — automated retention enforcement. Extends the lawful-deletion engine (SEC044) with more safe operational classes (chat messages, performance counters, delivery logs, finished media jobs,
// expired sharing permissions). This service seeds recommended rules (disabled until an admin enables them), reports what is due per class (a dry run), and runs the engine on demand. Held classes and
// individually held records are never touched. Nightly runs already happen in lawful-deletion-service.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { ADAPTERS, run } from "./lawful-deletion-service.js";
import { DAY } from "./a38-prv-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER", "REGISTRAR"];
export const RECOMMENDED = [
  {
    recordClass: "chat_messages",
    retainDays: 180,
    action: "delete",
    basis:
      "Support chat transcripts are kept 180 days to resolve complaints, then removed (data minimisation).",
  },
  {
    recordClass: "perf_rollups",
    retainDays: 14,
    action: "delete",
    basis: "Performance counters are operational and kept two weeks.",
  },
  {
    recordClass: "content_delivery_log",
    retainDays: 365,
    action: "delete",
    basis: "Signed-link delivery logs are kept a year for access investigations.",
  },
  {
    recordClass: "media_jobs_finished",
    retainDays: 60,
    action: "delete",
    basis: "Finished media-processing jobs are kept 60 days for troubleshooting.",
  },
  {
    recordClass: "sharing_grants_expired",
    retainDays: 365,
    action: "delete",
    basis: "Expired sharing permissions are kept a year as proof of what was authorised.",
  },
];
export async function seed(actor: { id: string; role: string }) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  let added = 0;
  for (const r of RECOMMENDED) {
    if (await prisma.retentionRule.findUnique({ where: { recordClass: r.recordClass } })) continue;
    await prisma.retentionRule.create({ data: { ...r, enabled: false, updatedById: actor.id } });
    added++;
  }
  await audit(actor.id, "RETENTION_RECOMMENDED_SEEDED", "RetentionRule", "seed", { added });
  return { added, note: "Rules are created switched off. Review and enable each one." };
}
export async function status(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rules = await prisma.retentionRule.findMany({ take: 100 }),
    holds = await prisma.legalHold.findMany({ where: { releasedAt: null }, take: 200 }),
    held = new Set(holds.map((h) => h.recordClass));
  const out = [];
  for (const r of rules) {
    const ad = ADAPTERS[r.recordClass];
    out.push({
      recordClass: r.recordClass,
      enabled: r.enabled,
      action: r.action,
      retainDays: r.retainDays,
      held: held.has(r.recordClass),
      automated: !!ad,
      dueNow:
        ad && r.action !== "review"
          ? await ad.count(new Date(now.getTime() - r.retainDays * DAY))
          : null,
      lastRunAt: r.lastRunAt,
      lastRunCount: r.lastRunCount,
    });
  }
  return { rules: out, classesWithHandlers: Object.keys(ADAPTERS).sort() };
}
export async function enforceNow(actor: { id: string; role: string }, dryRun = true) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  return run(actor, dryRun);
}
