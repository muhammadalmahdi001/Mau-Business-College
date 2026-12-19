// A38 FIL029/030/031 foundation — queue of media-processing jobs (image optimisation, video transcoding, document conversion). Jobs are queued per uploaded file, claimed one at a time by the worker, retried
// up to three times and kept for 60 days. The worker is started with the server; each job type has its own service that does the work and reports success or the reason it could not run.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { priorityFor } from "./queue-prioritization-service.js"; // A40 PERF010
import { JOB_KINDS, MAX_ATTEMPTS, jobProblem, nextStatus } from "./a38-lib-rules.js";
type Actor = { id: string; role: string };
type Runner = (
  job: { id: string; assetId: string; params: Record<string, unknown> },
  asset: { storageKey: string; mimeType: string; originalName: string },
) => Promise<Record<string, unknown>>;
const runners = new Map<string, Runner>();
export const registerRunner = (kind: string, r: Runner) => void runners.set(kind, r);
export async function enqueue(
  actor: Actor,
  assetId: string,
  kind: string,
  params: Record<string, unknown> = {},
) {
  const a = await prisma.mediaAsset.findUnique({
    where: { id: assetId },
    select: { ownerUserId: true, mimeType: true },
  });
  if (!a) return fail(404, "File not found.");
  if (
    a.ownerUserId !== actor.id &&
    !["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"].includes(actor.role)
  )
    return fail(403, "Not allowed.");
  const bad = jobProblem(kind, a.mimeType);
  if (bad) return fail(400, bad);
  if (
    await prisma.mediaJob.findFirst({
      where: { assetId, kind, status: { in: ["queued", "running"] } },
    })
  )
    return fail(409, "That job is already waiting.");
  const row = await prisma.mediaJob.create({
    data: {
      assetId,
      kind,
      params: params as never,
      requestedById: actor.id,
      priority: priorityFor(
        kind,
        actor.role,
        typeof params.purpose === "string" ? params.purpose : null,
      ),
    },
  });
  await audit(actor.id, "MEDIA_JOB_QUEUED", "MediaJob", row.id, { kind });
  return row;
}
export async function tick(now = new Date()) {
  const running = await prisma.mediaJob.count({ where: { status: "running" } });
  const kinds = Object.keys(JOB_KINDS),
    busy = new Set(
      (
        await prisma.mediaJob.findMany({
          where: { status: "running" },
          select: { kind: true },
          take: 20,
        })
      ).map((j) => j.kind),
    );
  void running;
  const job = await prisma.mediaJob.findFirst({
    where: {
      status: "queued",
      kind: { in: kinds.filter((k) => !busy.has(k) || JOB_KINDS[k].max > 1) },
    },
    orderBy: [{ priority: "asc" }, { createdAt: "asc" }],
  });
  if (!job) return { ran: false }; // A40 PERF010: most urgent first, oldest first within a priority
  const claim = await prisma.mediaJob.updateMany({
    where: { id: job.id, status: "queued" },
    data: { status: "running", attempts: job.attempts + 1 },
  });
  if (!claim.count) return { ran: false };
  const asset = await prisma.mediaAsset.findUnique({
      where: { id: job.assetId },
      select: { storageKey: true, mimeType: true, originalName: true },
    }),
    run = runners.get(job.kind);
  let ok = false,
    output: Record<string, unknown> = {},
    error: string | null = null;
  try {
    if (!asset) throw new Error("The file no longer exists.");
    if (!run) throw new Error("No worker is installed for this job type.");
    output = await run(
      { id: job.id, assetId: job.assetId, params: job.params as Record<string, unknown> },
      asset,
    );
    ok = true;
  } catch (e) {
    error = (e as Error).message.slice(0, 300);
  }
  await prisma.mediaJob.update({
    where: { id: job.id },
    data: {
      status: nextStatus(job.attempts + 1, ok),
      output: ok ? (output as never) : undefined,
      error,
      finishedAt: ok || job.attempts + 1 >= MAX_ATTEMPTS ? now : null,
    },
  });
  return { ran: true, id: job.id, ok };
}
export async function list(actor: Actor, o: { assetId?: string; status?: string } = {}) {
  const staff = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"].includes(actor.role);
  return prisma.mediaJob.findMany({
    where: {
      ...(o.assetId ? { assetId: o.assetId } : {}),
      ...(o.status ? { status: o.status } : {}),
      ...(staff ? {} : { requestedById: actor.id }),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
export async function retry(actor: Actor, id: string) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.mediaJob.updateMany({
    where: { id, status: "failed" },
    data: { status: "queued", attempts: 0, error: null, finishedAt: null },
  });
  return r.count ? { id, status: "queued" } : fail(404, "No failed job with that id.");
}
export const summary = async (actor: Actor) =>
  ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"].includes(actor.role)
    ? Object.fromEntries(
        (await prisma.mediaJob.groupBy({ by: ["kind", "status"], _count: { _all: true } })).map(
          (g) => [`${g.kind}:${g.status}`, g._count._all],
        ),
      )
    : fail(403, "Not allowed.");
let timer: NodeJS.Timeout | null = null;
export const startMediaJobWorker = () => {
  if (timer) return;
  timer = setInterval(() => void tick().catch(() => undefined), 15_000);
  timer.unref();
};
