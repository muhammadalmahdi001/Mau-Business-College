// A39 PERF037 — service-level objective monitoring. An objective states a target over a window: availability % (from the probes), p95 latency in ms, or error rate % (from the APM roll-ups), optionally for one route. status() measures each objective and reports met / missed with the error budget left (the share of allowed failure not yet used); a missed objective or an exhausted budget is flagged for the ICT office by alertBreaches().
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { BUCKETS, percentile } from "./a38-lms-rules.js";
import { errorRatePct, sloProblem, sloStatus, uptimePct } from "./a39-perf-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
export async function save(
  actor: { id: string; role: string },
  s: { name: string; kind: string; route?: string; target: number; windowDays?: number },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const d = { name: s.name, kind: s.kind, target: s.target, windowDays: s.windowDays ?? 30 };
  const bad = sloProblem(d);
  if (bad) return fail(400, bad);
  const row = await prisma.sloTarget.upsert({
    where: { name: s.name.trim() },
    create: { ...d, name: s.name.trim(), route: s.route ?? null, createdById: actor.id },
    update: { kind: s.kind, route: s.route ?? null, target: s.target, windowDays: d.windowDays },
  });
  await audit(actor.id, "SLO_SAVED", "SloTarget", row.id, d);
  return row;
}
export async function remove(actor: { id: string; role: string }, id: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const n = await prisma.sloTarget.deleteMany({ where: { id } });
  if (!n.count) return fail(404, "No such objective.");
  await audit(actor.id, "SLO_SAVED", "SloTarget", id, { removed: true });
  return { removed: true };
}
async function measured(
  s: { kind: string; route: string | null; windowDays: number },
  now: Date,
): Promise<number | null> {
  const since = new Date(now.getTime() - s.windowDays * 86_400_000);
  if (s.kind === "availability") {
    const rows = await prisma.availabilityProbe.findMany({
      where: { checkedAt: { gte: since }, ...(s.route ? { target: s.route } : {}) },
      take: 50_000,
    });
    return uptimePct(rows.map((r) => ({ ok: r.ok, at: r.checkedAt, latencyMs: r.latencyMs })));
  }
  const rows = await prisma.perfRollup.findMany({
    where: { bucket: { gte: since }, ...(s.route ? { route: s.route } : {}) },
    take: 50_000,
  });
  const count = rows.reduce((n, r) => n + r.count, 0);
  if (count < 20) return null;
  if (s.kind === "error_rate")
    return errorRatePct(
      count,
      rows.reduce((n, r) => n + r.errors, 0),
    );
  const hist = new Array(BUCKETS.length + 1).fill(0);
  for (const r of rows) (r.histogram as number[]).forEach((n, i) => (hist[i] += n));
  return percentile(hist, 0.95);
}
export async function status(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.sloTarget.findMany({ orderBy: { name: "asc" }, take: 100 });
  return Promise.all(
    rows.map(async (s) => {
      const m = await measured(s, now);
      return {
        id: s.id,
        name: s.name,
        kind: s.kind,
        route: s.route,
        target: s.target,
        windowDays: s.windowDays,
        measured: m,
        ...sloStatus(s.kind, s.target, m),
      };
    }),
  );
}
export async function alertBreaches(now = new Date()) {
  const rows = (await status({ role: "SUPER_ADMIN" }, now)) as {
    name: string;
    met: boolean | null;
    budgetRemainingPct: number | null;
  }[];
  const bad = rows.filter(
    (r) => r.met === false || (r.budgetRemainingPct !== null && r.budgetRemainingPct <= 10),
  );
  if (bad.length)
    for (const u of await activeUsersWithRole("ICT_ADMIN", 5))
      await notify(u, "Service objectives at risk", bad.map((b) => b.name).join(", "));
  return { atRisk: bad.length };
}
