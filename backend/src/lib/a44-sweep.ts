// A44 — periodic jobs: API usage counters flushed every minute; discussion digests (daily), moderation escalation (every 15 minutes), discussion retention (daily), idle group archival (daily), offline pack expiry (daily); live languages loaded at start. Disable with A44_SWEEP=false.
let timer: NodeJS.Timeout | null = null, n = 0;
export async function tick(now = new Date()) {
  const out: Record<string, unknown> = {}; const run = async (k: string, f: () => Promise<unknown>) => { try { out[k] = await f(); } catch (e) { out[k] = { error: (e as Error).message }; } };
  await run("usageFlush", async () => (await import("./api-usage-monitoring-service.js")).flush());
  if (n % 15 === 5) await run("escalation", async () => (await import("./moderation-escalation-service.js")).sweepDue(now));
  if (n % 1440 === 360) await run("digests", async () => (await import("./discussion-notifications-service.js")).runDigests(now));
  if (n % 1440 === 420) await run("retention", async () => (await import("./discussion-retention-policies-service.js")).sweep(now));
  if (n % 1440 === 480) await run("idleGroups", async () => (await import("./group-workspace-archival-service.js")).sweepIdle(90, now));
  if (n % 1440 === 540) await run("offlineExpiry", async () => (await import("./offline-content-expiry-service.js")).sweep(now));
  if (n % 1440 === 600) await run("usagePrune", async () => (await import("./api-usage-monitoring-service.js")).prune());
  n++; return out;
}
export const startA44Sweep = () => { if (timer || process.env.A44_SWEEP === "false") return; void import("./future-language-expansion-service.js").then((m) => m.boot()).catch(() => undefined); timer = setInterval(() => void tick().catch(() => undefined), 60_000); timer.unref?.(); };
export const stopA44Sweep = () => { if (timer) clearInterval(timer); timer = null; };
