// A39 BKP003 — configuration backups. snapshot() copies every system setting, feature flag and learning policy (secret-looking keys redacted) into a ConfigSnapshot with a SHA-256, records what changed since the previous snapshot, and logs a BackupRun of kind "config" so the run shows in backup health. restoreView() shows what a snapshot holds; it never applies it silently.
import crypto from "node:crypto";
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { configDiff, redactSecrets, stableJson } from "./a39-bkp-rules.js";
import { defineJob, dueJobs, listJobs, JOB_ADMINS, type JobInput } from "./backup-job-kit.js";
const KIND = "config",
  READ = [...JOB_ADMINS, "AUDITOR", "PRINCIPAL"];
export const define = (actor: { id: string; role: string }, j: JobInput) =>
  defineJob(KIND, actor, j);
export const list = (actor: { role: string }, now = new Date()) => listJobs(KIND, actor, now);
export const dueNow = async (now = new Date()) =>
  (await dueJobs(KIND, now)).map((j) => ({ id: j.id, name: j.name }));
export async function gather(): Promise<Record<string, unknown>> {
  const [settings, flags, policies] = await Promise.all([
    prisma.systemSetting.findMany({ take: 2000 }),
    prisma.featureFlag.findMany({ take: 500 }),
    prisma.learningPolicy.findMany({ take: 200 }),
  ]);
  return redactSecrets({
    ...Object.fromEntries(settings.map((s) => [`setting:${s.key}`, s.value])),
    ...Object.fromEntries(
      flags.map((f) => [
        `flag:${f.key}`,
        { enabled: f.enabled, percent: f.percent, roles: f.roles },
      ]),
    ),
    ...Object.fromEntries(policies.map((p) => [`policy:${p.key}`, p.value])),
  }) as Record<string, unknown>;
}
export async function snapshot(actor: { id: string; role: string } | null, jobId?: string) {
  if (actor && !JOB_ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const payload = await gather(),
    text = stableJson(payload),
    checksum = crypto.createHash("sha256").update(text).digest("hex");
  const prev = await prisma.configSnapshot.findFirst({ orderBy: { createdAt: "desc" } });
  const changes = configDiff((prev?.payload ?? {}) as Record<string, unknown>, payload);
  const row = await prisma.configSnapshot.create({
    data: {
      checksum,
      sizeBytes: Buffer.byteLength(text),
      payload: payload as never,
      changes: changes as never,
      takenById: actor?.id ?? "scheduler",
    },
  });
  const run = await prisma.backupRun.create({
    data: {
      provider: "app",
      location: `config-snapshot:${row.id}`,
      status: "success",
      sizeBytes: row.sizeBytes,
      checksum,
      finishedAt: new Date(),
      reportedBy: actor?.id ?? "scheduler",
      kind: KIND,
      jobId: jobId ?? null,
      encrypted: false,
    },
  });
  if (jobId)
    await prisma.backupJobDefinition.updateMany({
      where: { id: jobId },
      data: { lastRunAt: run.startedAt },
    });
  await audit(actor?.id ?? null, "BACKUP_REPORTED", "ConfigSnapshot", row.id, {
    changes: changes.length,
    kind: KIND,
  });
  return {
    id: row.id,
    checksum,
    sizeBytes: row.sizeBytes,
    changed: changes.length,
    changes: changes.slice(0, 50),
  };
}
export async function snapshots(actor: { role: string }) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  return (
    await prisma.configSnapshot.findMany({
      orderBy: { createdAt: "desc" },
      take: 30,
      select: {
        id: true,
        checksum: true,
        sizeBytes: true,
        changes: true,
        createdAt: true,
        takenById: true,
      },
    })
  ).map((s) => ({ ...s, changeCount: (s.changes as unknown[]).length }));
}
export async function restoreView(actor: { role: string }, id: string) {
  if (!JOB_ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const s = await prisma.configSnapshot.findUnique({ where: { id } });
  if (!s) return fail(404, "No such snapshot.");
  const now = await gather();
  return {
    id: s.id,
    takenAt: s.createdAt,
    differsFromNow: configDiff(s.payload as Record<string, unknown>, now),
    payload: s.payload,
  };
}
