// A39 ADM024 — failed-job recovery. One list of everything that failed: media jobs (image, video, document processing) and scheduled-task runs. A media job can be re-queued (retry); a scheduled-task failure is acknowledged with a note (the scheduler re-runs it on its own cycle). Every action leaves a FailedJobNote so the next administrator sees what was done, and jobs that were dealt with drop off the list.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { noteProblem } from "./a39-adm-rules.js";
import * as media from "./media-job-queue-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function failed(actor: { role: string }, days = 14, now = new Date()) {
  if (![...ADMINS, "QA_OFFICER"].includes(actor.role)) return fail(403, "Not allowed.");
  const since = new Date(now.getTime() - Math.min(days, 60) * 86_400_000);
  const [mj, sr, notes] = await Promise.all([
    prisma.mediaJob.findMany({
      where: { status: "failed", createdAt: { gte: since } },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.scheduledJobRun.findMany({
      where: { ok: false, finishedAt: { not: null }, startedAt: { gte: since } },
      orderBy: { startedAt: "desc" },
      take: 100,
    }),
    prisma.failedJobNote.findMany({ where: { createdAt: { gte: since } }, take: 500 }),
  ]);
  const handled = new Set(notes.map((n) => `${n.source}:${n.jobRef}`));
  const rows = [
    ...mj.map((j) => ({
      source: "media",
      jobRef: j.id,
      name: j.kind,
      failedAt: j.finishedAt ?? j.createdAt,
      attempts: j.attempts,
      error: j.error,
    })),
    ...sr.map((r) => ({
      source: "scheduled",
      jobRef: r.id,
      name: r.job,
      failedAt: r.finishedAt ?? r.startedAt,
      attempts: 1,
      error: r.error,
    })),
  ]
    .filter((r) => !handled.has(`${r.source}:${r.jobRef}`))
    .sort((a, b) => b.failedAt.getTime() - a.failedAt.getTime());
  return {
    count: rows.length,
    bySource: {
      media: rows.filter((r) => r.source === "media").length,
      scheduled: rows.filter((r) => r.source === "scheduled").length,
    },
    jobs: rows,
  };
}
export async function act(
  actor: { id: string; role: string },
  source: string,
  jobRef: string,
  action: string,
  note?: string,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = noteProblem({ source, action, note: note ?? "" });
  if (bad) return fail(400, bad);
  if (source === "media") {
    const j = await prisma.mediaJob.findUnique({ where: { id: jobRef } });
    if (!j) return fail(404, "No such job.");
    if (j.status !== "failed") return fail(409, "That job has not failed.");
    if (action === "retried") await media.retry(actor, jobRef);
  } else {
    const r = await prisma.scheduledJobRun.findUnique({ where: { id: jobRef } });
    if (!r) return fail(404, "No such task run.");
    if (action === "retried")
      return fail(
        400,
        "Scheduled tasks run again on their own cycle; acknowledge or escalate this failure instead.",
      );
  }
  const row = await prisma.failedJobNote.create({
    data: { source, jobRef, action, note: note?.trim() ?? null, byId: actor.id },
  });
  await audit(
    actor.id,
    "FAILED_JOB_HANDLED",
    source === "media" ? "MediaJob" : "ScheduledJobRun",
    jobRef,
    { action },
  );
  return row;
}
export async function retryAllMedia(actor: { id: string; role: string }, now = new Date()) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = (
    (await failed(actor, 7, now)) as { jobs: { source: string; jobRef: string }[] }
  ).jobs
    .filter((j) => j.source === "media")
    .slice(0, 50);
  let n = 0;
  for (const j of rows) {
    await act(actor, "media", j.jobRef, "retried");
    n++;
  }
  return { requeued: n };
}
export const history = async (actor: { role: string }) =>
  ADMINS.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.failedJobNote.findMany({ orderBy: { createdAt: "desc" }, take: 100 })
    : fail(403, "Not allowed.");
