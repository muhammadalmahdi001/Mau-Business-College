// A39 BKP002 — file-storage backups. Defines the file backup job and measures what it must cover: the number and size of stored media files and how many have no checksum (those cannot be verified after a restore).
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import {
  defineJob,
  dueJobs,
  listJobs,
  setEnabled,
  JOB_ADMINS,
  type JobInput,
} from "./backup-job-kit.js";
const KIND = "files";
export const define = (actor: { id: string; role: string }, j: JobInput) =>
  defineJob(KIND, actor, j);
export const setActive = (actor: { id: string; role: string }, id: string, enabled: boolean) =>
  setEnabled(KIND, actor, id, enabled);
export const list = (actor: { role: string }, now = new Date()) => listJobs(KIND, actor, now);
export const dueNow = async (now = new Date()) =>
  (await dueJobs(KIND, now)).map((j) => ({ id: j.id, name: j.name, target: j.target }));
/** What a file backup has to hold today. */
export async function scope(actor: { role: string }) {
  if (!JOB_ADMINS.includes(actor.role) && !["AUDITOR", "PRINCIPAL"].includes(actor.role))
    return fail(403, "Not allowed.");
  const [total, noHash, byKind] = await Promise.all([
    prisma.mediaAsset.aggregate({ _count: { _all: true }, _sum: { sizeBytes: true } }),
    prisma.mediaAsset.count({ where: { sha256: null } }),
    prisma.mediaAsset.groupBy({ by: ["kind"], _count: { _all: true }, _sum: { sizeBytes: true } }),
  ]);
  return {
    files: total._count._all,
    totalBytes: total._sum.sizeBytes ?? 0,
    withoutChecksum: noHash,
    byKind: byKind.map((k) => ({
      kind: k.kind,
      files: k._count._all,
      bytes: k._sum.sizeBytes ?? 0,
    })),
  };
}
