// A40 RPT040 — report generation failure handling. `attempt` runs a report builder under a recorded ReportRun: success closes it; a retryable failure (timeout, connection, deadlock) is rescheduled with back-off (2, 10, 30 minutes, three tries); a permanent one stops at once. The requester gets a plain-language message and, after the last try, a notification. `dueRetries` is swept by the server timer.
import { prisma } from "./prisma.js";
import { fail, notify } from "./a35-kit.js";
import {
  REPORT_MAX_ATTEMPTS,
  friendlyReportError,
  reportBackoffMinutes,
  retryable,
} from "./a40-rpt-rules.js";
type Actor = { id: string; role: string };
export async function attempt<T>(
  actor: Actor,
  key: string,
  build: () => Promise<T>,
  prior?: { runId: string; attempt: number },
  now = new Date(),
): Promise<
  | { ok: true; runId: string; result: T }
  | { ok: false; runId: string; message: string; willRetry: boolean; nextRetryAt: Date | null }
> {
  const run = prior
    ? await prisma.reportRun.update({
        where: { id: prior.runId },
        data: { status: "running", attempt: prior.attempt, nextRetryAt: null },
      })
    : await prisma.reportRun.create({
        data: { reportKey: key, requestedById: actor.id, startedAt: now },
      });
  try {
    const result = await build();
    await prisma.reportRun.update({
      where: { id: run.id },
      data: { status: "ok", finishedAt: new Date(), error: null },
    });
    return { ok: true, runId: run.id, result };
  } catch (e) {
    const n = run.attempt,
      again = retryable(e) && n < REPORT_MAX_ATTEMPTS,
      next = again ? new Date(now.getTime() + reportBackoffMinutes(n) * 60_000) : null,
      msg = friendlyReportError(e);
    await prisma.reportRun.update({
      where: { id: run.id },
      data: {
        status: again ? "retry_scheduled" : "failed",
        error: (e instanceof Error ? e.message : String(e)).slice(0, 300),
        nextRetryAt: next,
        finishedAt: again ? null : new Date(),
      },
    });
    if (!again) await notify(actor.id, "Report failed", `${key}: ${msg}`);
    return { ok: false, runId: run.id, message: msg, willRetry: again, nextRetryAt: next };
  }
}
export const dueRetries = (now = new Date()) =>
  prisma.reportRun.findMany({
    where: { status: "retry_scheduled", nextRetryAt: { lte: now } },
    take: 50,
  });
export async function status(actor: Actor, runId: string) {
  const r = await prisma.reportRun.findUnique({ where: { id: runId } });
  if (!r || (r.requestedById !== actor.id && !["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)))
    return fail(404, "Report run not found.");
  return {
    id: r.id,
    report: r.reportKey,
    status: r.status,
    attempt: r.attempt,
    nextRetryAt: r.nextRetryAt,
    message:
      r.status === "ok"
        ? "Ready."
        : r.status === "retry_scheduled"
          ? "Retrying automatically."
          : r.status === "failed"
            ? "Failed."
            : "Running.",
  };
}
export async function failures(actor: { role: string }) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "QA_OFFICER"].includes(actor.role))
    return fail(403, "Not allowed.");
  return prisma.reportRun.findMany({
    where: { status: { in: ["failed", "retry_scheduled"] } },
    orderBy: { startedAt: "desc" },
    take: 100,
  });
}
