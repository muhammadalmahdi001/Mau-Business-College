// A39 PERF019 — database capacity monitoring. snapshot() records the database size (pg_database_size) and the ten largest tables by live rows; capacity comes from DB_CAPACITY_BYTES (the plan's storage). report() gives usage %, growth-based days until full and a level (ok / warning / critical); a critical level notifies the ICT office. Snapshots are taken daily by the capacity sweep and kept for a year.
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { capacityLevel, daysUntilFull, usagePct } from "./a39-perf-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL"];
export async function snapshot(actor: { id: string; role: string } | null, now = new Date()) {
  if (actor && !ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const [sz] = await prisma.$queryRaw<
    { n: bigint }[]
  >`SELECT pg_database_size(current_database())::bigint AS n`;
  const top = await prisma.$queryRaw<
    { relname: string; n_live_tup: bigint }[]
  >`SELECT relname, n_live_tup FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 10`;
  const used = Number(sz.n),
    total = Number(process.env.DB_CAPACITY_BYTES ?? 0) || 0;
  const row = await prisma.capacitySnapshot.create({
    data: {
      kind: "db",
      usedBytes: used,
      totalBytes: total,
      metrics: {
        topTables: top.map((t) => ({ table: t.relname, rows: Number(t.n_live_tup) })),
      } as never,
      takenAt: now,
    },
  });
  if (actor) await audit(actor.id, "CAPACITY_SNAPSHOT", "CapacitySnapshot", row.id, { kind: "db" });
  return { id: row.id, usedBytes: used, totalBytes: total, configured: total > 0 };
}
export async function report(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const snaps = await prisma.capacitySnapshot.findMany({
    where: { kind: "db", takenAt: { gte: new Date(now.getTime() - 120 * 86_400_000) } },
    orderBy: { takenAt: "asc" },
    take: 400,
  });
  const last = snaps[snaps.length - 1];
  if (!last) return { snapshots: 0, message: "No snapshot yet. Take one first." };
  const total = last.totalBytes,
    pct = usagePct(last.usedBytes, total),
    days = total
      ? daysUntilFull(
          snaps.map((s) => ({ at: s.takenAt, usedBytes: s.usedBytes })),
          total,
        )
      : null;
  return {
    snapshots: snaps.length,
    usedBytes: last.usedBytes,
    totalBytes: total || null,
    usagePct: total ? pct : null,
    daysUntilFull: days,
    level: total ? capacityLevel(pct, days) : "unknown",
    topTables: (last.metrics as { topTables: unknown[] }).topTables,
    takenAt: last.takenAt,
    note: total ? null : "Set DB_CAPACITY_BYTES to the plan's storage to see usage and projection.",
  };
}
export async function alertIfCritical(now = new Date()) {
  const r = (await report({ role: "SUPER_ADMIN" }, now)) as {
    level?: string;
    usagePct?: number | null;
    daysUntilFull?: number | null;
  };
  if (r.level === "critical") {
    for (const u of await activeUsersWithRole("ICT_ADMIN", 5))
      await notify(
        u,
        "Database storage is nearly full",
        `Usage ${r.usagePct}%${r.daysUntilFull !== null && r.daysUntilFull !== undefined ? `, about ${r.daysUntilFull} days left` : ""}.`,
      );
    return { alerted: true };
  }
  return { alerted: false };
}
