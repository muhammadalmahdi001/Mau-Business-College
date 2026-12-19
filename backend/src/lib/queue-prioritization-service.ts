// A40 PERF010 — queue prioritisation. Media jobs get a priority (1 most urgent to 9): exam evidence first, live-class recordings next, support attachments, then everyday conversions; administrators' own jobs are bumped one step. The worker claims by priority then age (media-job-queue-service.tick). `reprioritise` lets an administrator move one queued job; `overview` shows the queue by priority.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { mediaPriority, priorityProblem } from "./a40-perf-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export const priorityFor = (kind: string, role: string, purpose?: string | null) =>
  mediaPriority(kind, role, purpose);
export async function reprioritise(
  actor: { id: string; role: string },
  jobId: string,
  priority: number,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = priorityProblem(priority);
  if (bad) return fail(400, bad);
  const r = await prisma.mediaJob.updateMany({
    where: { id: jobId, status: "queued" },
    data: { priority },
  });
  if (!r.count) return fail(409, "Only a waiting job can be moved.");
  await audit(actor.id, "MEDIA_JOB_REPRIORITISED", "MediaJob", jobId, { priority });
  return { id: jobId, priority };
}
export async function overview(actor: { role: string }) {
  if (!ADMINS.includes(actor.role) && actor.role !== "QA_OFFICER") return fail(403, "Not allowed.");
  const rows = await prisma.mediaJob.groupBy({
    by: ["priority"],
    where: { status: "queued" },
    _count: { _all: true },
    _min: { createdAt: true },
    orderBy: { priority: "asc" },
  });
  return rows.map((r) => ({
    priority: r.priority,
    waiting: r._count._all,
    oldest: r._min.createdAt,
  }));
}
