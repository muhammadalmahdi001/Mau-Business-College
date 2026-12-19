// A38 LMS024 — automated database backup integration. The backup job (pg_dump cron, provider snapshot, anything that can POST) reports each run to /api/registry-lms38/backups/report with the shared
// token BACKUP_HOOK_TOKEN; staff can also log a run by hand. Health compares the last good run with the recovery-point objective from the DR plan and alerts admins when it is stale or failing.
import crypto from "node:crypto";
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { backupHealth } from "./a38-lms-rules.js";
import { isKind } from "./a39-bkp-rules.js";
import { raise as raiseAlert } from "./backup-alert-routing-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
const same = (a: string, b: string) =>
  a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
type Report = {
  provider: string;
  location: string;
  status: string;
  sizeBytes?: number;
  checksum?: string;
  startedAt?: Date;
  finishedAt?: Date;
  kind?: string;
  jobId?: string;
  encrypted?: boolean;
  keyVersion?: number;
};
const clean = (r: Report) =>
  !r.provider.trim() || !r.location.trim()
    ? "Say which provider and where the backup is stored."
    : !["success", "failed", "running"].includes(r.status)
      ? "Status is success, failed or running."
      : (r.sizeBytes ?? 0) < 0
        ? "Size cannot be negative."
        : r.status === "success" && !r.sizeBytes
          ? "A successful backup with no size is suspicious; report the size."
          : null;
export async function reportFromJob(token: string | undefined, r: Report) {
  const want = process.env.BACKUP_HOOK_TOKEN;
  if (!want || want.length < 24)
    return fail(503, "Backup reporting is not configured on this server.");
  if (!token || !same(token, want)) return fail(401, "Invalid backup token.");
  return store("backup-job", r);
}
export async function reportByStaff(actor: { id: string; role: string }, r: Report) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  return store(actor.id, r);
}
async function store(by: string, r: Report) {
  const bad = clean(r);
  if (bad) return fail(400, bad);
  const row = await prisma.backupRun.create({
    data: {
      provider: r.provider.trim(),
      location: r.location.trim().slice(0, 300),
      status: r.status,
      sizeBytes: r.sizeBytes ?? 0,
      checksum: r.checksum ?? null,
      startedAt: r.startedAt ?? new Date(),
      finishedAt: r.status === "running" ? null : (r.finishedAt ?? new Date()),
      reportedBy: by,
      kind: r.kind && isKind(r.kind) ? r.kind : "db",
      jobId: r.jobId ?? null,
      encrypted: r.encrypted ?? false,
      keyVersion: r.keyVersion ?? null,
    },
  });
  if (r.jobId)
    await prisma.backupJobDefinition.updateMany({
      where: { id: r.jobId },
      data: { lastRunAt: row.startedAt },
    });
  await audit(by === "backup-job" ? null : by, "BACKUP_REPORTED", "BackupRun", row.id, {
    status: r.status,
  });
  if (r.status === "failed")
    await alertAdmins("A database backup failed", `${r.provider}: ${r.location}`);
  return { id: row.id, status: row.status };
}
async function alertAdmins(title: string, body: string) {
  try {
    if (await prisma.backupAlertRoute.count()) {
      await raiseAlert(title.includes("failed") ? "critical" : "warning", title, body);
      return;
    }
  } catch {
    /* fall back to administrators */
  }
  for (const id of await activeUsersWithRole("SUPER_ADMIN", 5)) await notify(id, title, body);
  for (const id of await activeUsersWithRole("ICT_ADMIN", 5)) await notify(id, title, body);
}
export async function rpoMinutes() {
  const p = await prisma.disasterRecoveryPlan.findFirst({
    where: { status: "approved" },
    orderBy: { version: "desc" },
  });
  return p?.rpoMinutes ?? 1440;
}
export async function health(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const runs = await prisma.backupRun.findMany({
    where: { startedAt: { gte: new Date(now.getTime() - 14 * 86_400_000) } },
    orderBy: { startedAt: "desc" },
    take: 500,
  });
  const rpo = await rpoMinutes();
  return {
    rpoMinutes: rpo,
    ...backupHealth(runs, rpo, now),
    recent: runs.slice(0, 15),
    hookConfigured: !!process.env.BACKUP_HOOK_TOKEN && process.env.BACKUP_HOOK_TOKEN.length >= 24,
  };
}
let lastAlertAt = 0;
export async function checkAndAlert(now = new Date()) {
  const runs = await prisma.backupRun.findMany({ orderBy: { startedAt: "desc" }, take: 200 }),
    rpo = await rpoMinutes(),
    h = backupHealth(runs, rpo, now);
  if (
    !h.withinRpo &&
    now.getTime() - lastAlertAt > 6 * 3_600_000 &&
    process.env.BACKUP_HOOK_TOKEN
  ) {
    lastAlertAt = now.getTime();
    await alertAdmins(
      "No recent database backup",
      h.lastSuccessAt
        ? `Last good backup was ${h.ageMinutes} minutes ago; the plan allows ${rpo}.`
        : "No successful backup has ever been reported.",
    );
    return { alerted: true };
  }
  return { alerted: false };
}
let timer: NodeJS.Timeout | null = null;
export const startBackupIntegrationSweep = () => {
  if (timer) return;
  timer = setInterval(() => void checkAndAlert().catch(() => undefined), 3_600_000);
  timer.unref();
};
