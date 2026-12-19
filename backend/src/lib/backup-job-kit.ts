// A39 BKP001–003 — shared mechanics for scheduled backup jobs. Each backup kind (database, files, configuration) has its own feature service; they all define, list and mark jobs through here.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { jobDue, jobProblem, nextRunAt } from "./a39-bkp-rules.js";
export const JOB_ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export type JobInput = {
  name: string;
  everyMinutes: number;
  target: string;
  retainDays?: number;
  encrypted?: boolean;
  ownerId?: string;
};
export async function defineJob(kind: string, actor: { id: string; role: string }, j: JobInput) {
  if (!JOB_ADMINS.includes(actor.role))
    return fail(403, "Only the ICT office defines backup jobs.");
  const bad = jobProblem({
    kind,
    name: j.name,
    everyMinutes: j.everyMinutes,
    target: j.target,
    retainDays: j.retainDays ?? 30,
  });
  if (bad) return fail(400, bad);
  if (j.encrypted === false) return fail(400, "Backups must be encrypted. Turn encryption on.");
  const dup = await prisma.backupJobDefinition.findUnique({ where: { name: j.name.trim() } });
  if (dup) return fail(409, "A job with that name exists.");
  const row = await prisma.backupJobDefinition.create({
    data: {
      kind,
      name: j.name.trim(),
      everyMinutes: j.everyMinutes,
      target: j.target.trim(),
      retainDays: j.retainDays ?? 30,
      encrypted: true,
      ownerId: j.ownerId ?? actor.id,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "BACKUP_JOB_DEFINED", "BackupJobDefinition", row.id, {
    kind,
    everyMinutes: j.everyMinutes,
  });
  return row;
}
export async function setEnabled(
  kind: string,
  actor: { id: string; role: string },
  id: string,
  enabled: boolean,
) {
  if (!JOB_ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const j = await prisma.backupJobDefinition.findUnique({ where: { id } });
  if (!j || j.kind !== kind) return fail(404, "No such job.");
  const row = await prisma.backupJobDefinition.update({ where: { id }, data: { enabled } });
  await audit(actor.id, "BACKUP_JOB_DEFINED", "BackupJobDefinition", id, { enabled });
  return row;
}
export async function listJobs(kind: string, actor: { role: string }, now = new Date()) {
  if (![...JOB_ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"].includes(actor.role))
    return fail(403, "Not allowed.");
  const rows = await prisma.backupJobDefinition.findMany({
    where: { kind },
    orderBy: { name: "asc" },
    take: 100,
  });
  return rows.map((j) => ({
    ...j,
    due: jobDue(j, now),
    nextRunAt: j.enabled ? nextRunAt(j, now) : null,
  }));
}
export async function dueJobs(kind: string, now = new Date()) {
  const rows = await prisma.backupJobDefinition.findMany({
    where: { kind, enabled: true },
    take: 200,
  });
  return rows.filter((j) => jobDue(j, now));
}
