// A42 — periodic jobs: overdue accessibility fixes (hourly), path support referrals and remedial/enrichment offers (every 6 hours), model drift (daily), stuck code-runner attempts (every 10 minutes). Disable with A42_SWEEP=false.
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
  if (n % 10 === 0)
    await run("runnerRetry", async () =>
      (await import("./coding-assessment-integration-service.js")).requeueStuck(now),
    );
  if (n % 60 === 20)
    await run("a11yOverdue", async () =>
      (await import("./accessibility-remediation-tracking-service.js")).sweepOverdue(now),
    );
  if (n % 360 === 90)
    await run("pathReferrals", async () =>
      (await import("./path-support-referral-service.js")).sweep(now),
    );
  if (n % 1440 === 300)
    await run("modelDrift", async () => (await import("./model-monitoring-service.js")).sweep(now));
  n++;
  return out;
}
export const startA42Sweep = () => {
  if (timer || process.env.A42_SWEEP === "false") return;
  timer = setInterval(() => void tick().catch(() => undefined), 60_000);
  timer.unref?.();
};
