// A41 — periodic jobs: search index reconcile (hourly) and search health probe (every 10 minutes), support reminders due (every minute), maintenance notices (every 5 minutes), challenge and streak upkeep (hourly). Disable with A41_SWEEP=false.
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
  await run("supportReminders", async () =>
    (await import("./learning-support-reminder-service.js")).sweep(now),
  );
  if (n % 5 === 0)
    await run("maintenanceNotices", async () =>
      (await import("./downtime-notification-service.js")).sweep(now),
    );
  if (n % 10 === 0)
    await run("searchHealth", async () =>
      (await import("./search-service-health-monitoring-service.js")).probe(null, now),
    );
  if (n % 60 === 30)
    await run("searchReconcile", async () =>
      (await import("./search-index-update-service.js")).reconcile(null),
    );
  if (n % 60 === 45)
    await run("challenges", async () =>
      (await import("./optional-learning-challenge-service.js")).sweep(now),
    );
  n++;
  return out;
}
export const startA41Sweep = () => {
  if (timer || process.env.A41_SWEEP === "false") return;
  timer = setInterval(() => void tick().catch(() => undefined), 60_000);
  timer.unref?.();
};
