// A39 PERF024 — slow-query detection. install(client) adds a Prisma middleware that times every query; anything slower than the threshold (setting perf.slowQueryMs, default 500 ms) is written to SlowQueryLog, at most 30 a minute so a bad hour cannot flood the table. report() ranks models by slow-query count and worst time. Rows are kept for 14 days. The middleware never throws and adds no work to fast queries beyond reading the clock.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { worstModels } from "./a39-perf-rules.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"];
let thresholdMs = 500,
  installed = false,
  windowStart = 0,
  writtenThisMinute = 0;
export const threshold = () => thresholdMs;
export async function setThreshold(actor: { id: string; role: string }, ms: number) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)) return fail(403, "Not allowed.");
  if (!Number.isInteger(ms) || ms < 50 || ms > 30_000) return fail(400, "Between 50 and 30000 ms.");
  await prisma.systemSetting.upsert({
    where: { key: "perf.slowQueryMs" },
    create: { key: "perf.slowQueryMs", value: ms as never, updatedById: actor.id },
    update: { value: ms as never, updatedById: actor.id },
  });
  thresholdMs = ms;
  return { thresholdMs };
}
export async function loadThreshold() {
  const r = await prisma.systemSetting
    .findUnique({ where: { key: "perf.slowQueryMs" } })
    .catch(() => null);
  if (typeof r?.value === "number") thresholdMs = r.value;
  return thresholdMs;
}
export function install(
  client: {
    $use?: (
      fn: (
        params: { model?: string; action: string },
        next: (p: unknown) => Promise<unknown>,
      ) => Promise<unknown>,
    ) => void;
  } = prisma as never,
) {
  if (installed || typeof client.$use !== "function") return false;
  installed = true;
  client.$use(async (params, next) => {
    const t0 = Date.now();
    try {
      return await next(params);
    } finally {
      const ms = Date.now() - t0;
      if (ms >= thresholdMs && params.model && params.model !== "SlowQueryLog") {
        const now = Date.now();
        if (now - windowStart > 60_000) {
          windowStart = now;
          writtenThisMinute = 0;
        }
        if (writtenThisMinute < 30) {
          writtenThisMinute++;
          void prisma.slowQueryLog
            .create({ data: { model: params.model, action: params.action, ms } })
            .catch(() => undefined);
        }
      }
    }
  });
  return true;
}
export async function report(actor: { role: string }, days = 7, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.slowQueryLog.findMany({
    where: { at: { gte: new Date(now.getTime() - Math.min(days, 14) * 86_400_000) } },
    orderBy: { ms: "desc" },
    take: 5000,
  });
  return {
    thresholdMs,
    count: rows.length,
    byModel: worstModels(rows).slice(0, 15),
    slowest: rows
      .slice(0, 10)
      .map((r) => ({ model: r.model, action: r.action, ms: r.ms, at: r.at })),
  };
}
export const prune = (now = new Date()) =>
  prisma.slowQueryLog.deleteMany({
    where: { at: { lt: new Date(now.getTime() - 14 * 86_400_000) } },
  });
