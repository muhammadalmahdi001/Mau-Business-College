// A40 — periodic jobs: personal calendar reminders (every minute), report retries (every minute) and calendar-sync retries listing (every 5 minutes). Isolated per task; disable with A40_SWEEP=false.
import { sweep as reminderSweep } from "./calendar-reminder-service.js";
import { prisma } from "./prisma.js";
import { dueRetries as reportRetries } from "./report-generation-failure-service.js";
import { dueRetries as syncRetries } from "./event-sync-error-service.js";
import { run as runReport } from "./report-hub-service.js";
let timer: NodeJS.Timeout | null = null,
  n = 0;
export async function tick(now = new Date()) {
  const out: Record<string, unknown> = {};
  const run = async (k: string, f: () => Promise<unknown>) => {
    try {
      out[k] = await f();
    } catch (e) {
      out[k] = { error: (e as Error).message };
    }
  };
  await run("reminders", () => reminderSweep(now));
  await run("reportRetries", async () => {
    const due = await reportRetries(now);
    let ok = 0;
    for (const r of due) {
      const u = await prisma.user.findUnique({
        where: { id: r.requestedById },
        select: { id: true, role: true },
      });
      if (!u) continue;
      try {
        await runReport({ id: u.id, role: u.role }, r.reportKey, {
          prior: { runId: r.id, attempt: r.attempt + 1 },
        });
        ok++;
      } catch {
        /* stays scheduled or failed: recorded on the run */
      }
    }
    return { due: due.length, ok };
  });
  if (n++ % 5 === 0)
    await run("syncRetries", async () => ({ due: (await syncRetries(now)).length }));
  return out;
}
export const startA40Sweep = () => {
  if (timer || process.env.A40_SWEEP === "false") return;
  timer = setInterval(() => void tick().catch(() => undefined), 60_000);
  timer.unref?.();
};
