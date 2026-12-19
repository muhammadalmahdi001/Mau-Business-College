// A35 DATA032 — bulk export job management: an export is a job (queued → running → ready | failed | cancelled) with an owner, parameters, row count, SHA-256, expiry and download limit. People see and cancel their own; the registrar and admins see everyone's. At most 5 live jobs per person; a job stuck in "queued" is picked up again by the sweep. The file is produced by the per-kind builders and fetched with export-download-service.
import { prisma } from "./prisma.js";
import {
  expiryFrom,
  fileHash,
  hashToken,
  MAX_DOWNLOADS,
  MAX_ACTIVE_JOBS,
  MAX_ROWS,
  cancelProblem,
  kindsFor,
  mayRunJob,
  newToken,
  paramsProblem,
  toCsv,
  type JobParams,
} from "./a35-dex-rules.js";
import { buildCourseExport } from "./course-data-export-service.js";
import { buildAttendanceExport } from "./attendance-data-export-service.js";
import { buildAssessmentExport } from "./assessment-data-export-service.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
const ADMINS = ["SUPER_ADMIN", "REGISTRAR", "ICT_ADMIN", "AUDITOR"];
const BUILDERS: Record<
  string,
  (p: JobParams) => Promise<{ cols: string[]; rows: Record<string, unknown>[] }>
> = {
  courses: buildCourseExport,
  attendance: buildAttendanceExport,
  assessments: buildAssessmentExport,
};
const view = (j: {
  id: string;
  kind: string;
  params: unknown;
  status: string;
  rowCount: number | null;
  sha256: string | null;
  error: string | null;
  downloads: number;
  maxDownloads: number;
  expiresAt: Date;
  createdAt: Date;
  finishedAt: Date | null;
  requestedById: string;
}) => ({
  id: j.id,
  kind: j.kind,
  params: j.params,
  status: j.status,
  rows: j.rowCount,
  sha256: j.sha256,
  error: j.error,
  downloads: j.downloads,
  downloadsLeft: Math.max(0, j.maxDownloads - j.downloads),
  expiresAt: j.expiresAt,
  createdAt: j.createdAt,
  finishedAt: j.finishedAt,
  requestedById: j.requestedById,
});

export async function createJob(actor: Actor, kind: string, params: JobParams) {
  if (!mayRunJob(actor.role, kind))
    fail(403, `You can export: ${kindsFor(actor.role).join(", ") || "nothing"}.`);
  const bad = paramsProblem(kind, params);
  if (bad) fail(400, bad);
  const live = await prisma.exportJob.count({
    where: {
      requestedById: actor.id,
      status: { in: ["queued", "running", "ready"] },
      expiresAt: { gt: new Date() },
      kind: { not: "portability" },
    },
  });
  if (live >= MAX_ACTIVE_JOBS)
    fail(429, `You already have ${MAX_ACTIVE_JOBS} exports waiting. Download or cancel one first.`);
  const token = newToken();
  const job = await prisma.exportJob.create({
    data: {
      kind,
      params: params as object,
      requestedById: actor.id,
      requestedByRole: actor.role,
      tokenHash: hashToken(token),
      maxDownloads: MAX_DOWNLOADS,
      expiresAt: expiryFrom(new Date()),
    },
  });
  await audit(actor.id, "EXPORT_JOB_REQUESTED", "ExportJob", job.id, { kind, params });
  setImmediate(() => void runJob(job.id).catch((e) => console.error("[export-job]", e)));
  return {
    ...view(job),
    downloadToken: token,
    note: "Keep the token: it is needed to download and can't be shown again.",
  };
}
export async function runJob(id: string) {
  const claimed = await prisma.exportJob.updateMany({
    where: { id, status: "queued" },
    data: { status: "running", startedAt: new Date() },
  });
  if (!claimed.count) return null;
  const job = await prisma.exportJob.findUnique({ where: { id } });
  if (!job) return null;
  try {
    const b = BUILDERS[job.kind];
    if (!b) throw new Error(`No builder for ${job.kind}`);
    const { cols, rows } = await b(job.params as JobParams);
    if (rows.length > MAX_ROWS) throw new Error(`More than ${MAX_ROWS} rows: narrow the filter.`);
    const csv = toCsv(cols, rows);
    const done = await prisma.exportJob.updateMany({
      where: { id, status: "running" },
      data: {
        status: "ready",
        content: csv,
        rowCount: rows.length,
        sha256: fileHash(csv),
        finishedAt: new Date(),
      },
    }); // a cancel during the run wins
    if (done.count)
      await audit(job.requestedById, "EXPORT_JOB_READY", "ExportJob", id, { rows: rows.length });
  } catch (e) {
    await prisma.exportJob.updateMany({
      where: { id, status: "running" },
      data: {
        status: "failed",
        error: String((e as Error).message).slice(0, 300),
        finishedAt: new Date(),
      },
    });
  }
  return prisma.exportJob.findUnique({ where: { id } });
}
export async function myJobs(actor: Actor, all = false) {
  const scope = all && ADMINS.includes(actor.role) ? {} : { requestedById: actor.id };
  return (
    await prisma.exportJob.findMany({
      where: { ...scope, kind: { not: "portability" } },
      orderBy: { createdAt: "desc" },
      take: 100,
    })
  ).map(view);
}
export async function jobStatus(actor: Actor, id: string) {
  const j = await prisma.exportJob.findUnique({ where: { id } });
  if (!j || (j.requestedById !== actor.id && !ADMINS.includes(actor.role)))
    return fail(404, "Export not found.");
  return view(j);
}
export async function cancelJob(actor: Actor, id: string) {
  const j = await prisma.exportJob.findUnique({ where: { id } });
  if (!j || (j.requestedById !== actor.id && !ADMINS.includes(actor.role)))
    return fail(404, "Export not found.");
  const bad = cancelProblem(j.status);
  if (bad) fail(409, bad);
  await prisma.exportJob.update({
    where: { id },
    data: { status: "cancelled", cancelledAt: new Date(), content: null },
  });
  await audit(actor.id, "EXPORT_JOB_CANCELLED", "ExportJob", id);
  return { cancelled: true };
}
/** Picks up jobs that were queued but never ran (the server restarted). */
export async function sweepStuckJobs(now = new Date()) {
  const stuck = await prisma.exportJob.findMany({
    where: {
      status: "queued",
      createdAt: { lt: new Date(now.getTime() - 120_000) },
      expiresAt: { gt: now },
    },
    select: { id: true },
    take: 20,
  });
  for (const s of stuck) await runJob(s.id);
  return { rerun: stuck.length };
}
