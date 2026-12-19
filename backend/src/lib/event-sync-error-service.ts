// A40 CAL023 — event synchronisation error handling. Each failed item is stored with a code; retryable codes (timeout, rate limit, network, unavailable) get a back-off retry time on the run, permanent ones (expired auth, bad event) are listed for a person to fix. Black: needs a real provider feed to exercise end to end.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  SYNC_ERROR_CODES,
  SYNC_MAX_ATTEMPTS,
  syncBackoffMinutes,
  syncErrorRetryable,
} from "./a40-cal-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
type Actor = { id: string; role: string };
export async function record(
  actor: Actor,
  runId: string,
  o: { itemRef: string; code: string; message: string },
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!SYNC_ERROR_CODES.includes(o.code))
    return fail(400, `Error code: ${SYNC_ERROR_CODES.join(", ")}.`);
  const run = await prisma.calendarSyncRun.findUnique({ where: { id: runId } });
  if (!run) return fail(404, "Run not found.");
  const retryable = syncErrorRetryable(o.code);
  const row = await prisma.calendarSyncError.create({
    data: {
      runId,
      itemRef: o.itemRef.slice(0, 120),
      code: o.code,
      message: o.message.slice(0, 300),
      retryable,
    },
  });
  if (retryable && run.attempt < SYNC_MAX_ATTEMPTS)
    await prisma.calendarSyncRun.update({
      where: { id: runId },
      data: { nextRetryAt: new Date(now.getTime() + syncBackoffMinutes(run.attempt) * 60_000) },
    });
  return {
    id: row.id,
    retryable,
    nextRetryAt:
      retryable && run.attempt < SYNC_MAX_ATTEMPTS
        ? new Date(now.getTime() + syncBackoffMinutes(run.attempt) * 60_000)
        : null,
    gaveUp: retryable && run.attempt >= SYNC_MAX_ATTEMPTS,
  };
}
export async function dueRetries(now = new Date()) {
  return prisma.calendarSyncRun.findMany({
    where: {
      status: { in: ["partial", "failed"] },
      nextRetryAt: { lte: now },
      attempt: { lt: SYNC_MAX_ATTEMPTS },
    },
    take: 50,
  });
}
export async function startRetry(actor: Actor, runId: string, now = new Date()) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.calendarSyncRun.findUnique({ where: { id: runId } });
  if (!r) return fail(404, "Run not found.");
  if (r.attempt >= SYNC_MAX_ATTEMPTS)
    return fail(409, "No retries left; fix the permanent errors first.");
  const next = await prisma.calendarSyncRun.create({
    data: {
      provider: r.provider,
      direction: r.direction,
      attempt: r.attempt + 1,
      startedById: actor.id,
      startedAt: now,
    },
  });
  await prisma.calendarSyncRun.update({ where: { id: runId }, data: { nextRetryAt: null } });
  await audit(actor.id, "CALENDAR_SYNC_RETRY", "CalendarSyncRun", next.id, { of: runId });
  return next;
}
export const open = (actor: { role: string }) =>
  ADMINS.includes(actor.role)
    ? prisma.calendarSyncError.findMany({
        where: { resolvedAt: null },
        orderBy: { createdAt: "desc" },
        take: 100,
      })
    : fail(403, "Not allowed.");
export async function resolve(actor: Actor, id: string, now = new Date()) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.calendarSyncError.updateMany({
    where: { id, resolvedAt: null },
    data: { resolvedAt: now },
  });
  return r.count ? { resolved: true } : fail(404, "Error not found or already resolved.");
}
