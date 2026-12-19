// A40 CAL022 — calendar synchronisation monitoring. A sync worker (Google, Outlook or an ICS feed) opens a run, reports counts and closes it; health() judges the provider from its recent runs (stale, stuck, failing). Black: a real provider feed was not available to run against.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { syncHealth, syncRunProblem } from "./a40-cal-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "REGISTRAR", "PRINCIPAL", "AUDITOR"];
type Actor = { id: string; role: string };
export async function open(
  actor: Actor,
  o: { provider: string; direction?: string },
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = syncRunProblem(o);
  if (bad) return fail(400, bad);
  if (
    await prisma.calendarSyncRun.findFirst({
      where: {
        provider: o.provider,
        status: "running",
        startedAt: { gt: new Date(now.getTime() - 30 * 60_000) },
      },
    })
  )
    return fail(409, "A sync for that provider is already running.");
  return prisma.calendarSyncRun.create({
    data: {
      provider: o.provider,
      direction: o.direction ?? "import",
      startedById: actor.id,
      startedAt: now,
    },
  });
}
export async function close(
  actor: Actor,
  id: string,
  o: { itemsSeen: number; itemsFailed: number; errorSummary?: string },
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.calendarSyncRun.findUnique({ where: { id } });
  if (!r) return fail(404, "Run not found.");
  if (r.finishedAt) return fail(409, "That run is already closed.");
  if (o.itemsFailed > o.itemsSeen || o.itemsSeen < 0 || o.itemsFailed < 0)
    return fail(400, "Failed items cannot exceed items seen.");
  const status = o.itemsFailed === 0 ? "ok" : o.itemsFailed === o.itemsSeen ? "failed" : "partial";
  const row = await prisma.calendarSyncRun.update({
    where: { id },
    data: {
      status,
      itemsSeen: o.itemsSeen,
      itemsFailed: o.itemsFailed,
      errorSummary: o.errorSummary?.slice(0, 300) ?? null,
      finishedAt: now,
    },
  });
  if (status === "failed")
    for (const a of await activeUsersWithRole("ICT_ADMIN", 5))
      await notify(
        a,
        "Calendar sync failed",
        `${r.provider}: ${o.errorSummary ?? "all items failed"}`,
      );
  await audit(actor.id, "CALENDAR_SYNC_CLOSED", "CalendarSyncRun", id, { status });
  return row;
}
export async function health(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const runs = await prisma.calendarSyncRun.findMany({ orderBy: { startedAt: "desc" }, take: 200 }),
    out: Record<string, unknown> = {};
  for (const p of [...new Set(runs.map((r) => r.provider))])
    out[p] = syncHealth(
      runs.filter((r) => r.provider === p),
      now,
    );
  return { providers: out, recent: runs.slice(0, 20) };
}
