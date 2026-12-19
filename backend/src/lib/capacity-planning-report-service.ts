// A39 PERF035 — capacity-planning reports. generate() reads the database and storage snapshots, projects days until each is full from its growth trend, lists the busiest routes and the media-queue depth, writes recommendations in plain words, and stores the whole report (with a CSV) as a PerfReport so a month-end report can be compared with the last. Needs at least three snapshots per kind before it will project.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { capacityLevel, daysUntilFull, toCsv, usagePct } from "./a39-perf-rules.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"];
const mb = (n: number) => Math.round(n / 1_048_576);
export async function generate(actor: { id: string; role: string }, now = new Date()) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)) return fail(403, "Not allowed.");
  const since = new Date(now.getTime() - 120 * 86_400_000);
  const sections: Record<string, unknown> = {},
    recs: string[] = [],
    rows: unknown[][] = [];
  for (const kind of ["db", "storage"]) {
    const snaps = await prisma.capacitySnapshot.findMany({
        where: { kind, takenAt: { gte: since } },
        orderBy: { takenAt: "asc" },
        take: 400,
      }),
      last = snaps[snaps.length - 1];
    if (!last) {
      sections[kind] = { snapshots: 0 };
      recs.push(
        `Take ${kind === "db" ? "database" : "storage"} snapshots daily so growth can be projected.`,
      );
      continue;
    }
    const pct = usagePct(last.usedBytes, last.totalBytes),
      days = last.totalBytes
        ? daysUntilFull(
            snaps.map((s) => ({ at: s.takenAt, usedBytes: s.usedBytes })),
            last.totalBytes,
          )
        : null,
      level = last.totalBytes ? capacityLevel(pct, days) : "unknown";
    sections[kind] = {
      snapshots: snaps.length,
      usedMb: mb(last.usedBytes),
      totalMb: last.totalBytes ? mb(last.totalBytes) : null,
      usagePct: last.totalBytes ? pct : null,
      daysUntilFull: days,
      level,
    };
    rows.push([
      kind,
      mb(last.usedBytes),
      last.totalBytes ? mb(last.totalBytes) : "",
      last.totalBytes ? pct : "",
      days ?? "",
      level,
    ]);
    if (level === "critical")
      recs.push(
        `${kind === "db" ? "Database" : "Storage"} is ${days !== null ? `about ${days} days from full` : `${pct}% used`}: add capacity or archive data now.`,
      );
    else if (level === "warning")
      recs.push(
        `${kind === "db" ? "Database" : "Storage"} should be expanded within ${days ?? "the next 60"} days.`,
      );
    else if (!last.totalBytes)
      recs.push(
        `Set ${kind === "db" ? "DB_CAPACITY_BYTES" : "STORAGE_CAPACITY_BYTES"} so usage can be measured.`,
      );
  }
  const routes = await prisma.perfRollup.groupBy({
    by: ["route"],
    where: { bucket: { gte: new Date(now.getTime() - 7 * 86_400_000) } },
    _sum: { count: true, totalMs: true },
    orderBy: { _sum: { count: "desc" } },
    take: 10,
  });
  sections.busiestRoutes = routes.map((r) => ({
    route: r.route,
    requests: r._sum.count ?? 0,
    avgMs: Math.round((r._sum.totalMs ?? 0) / Math.max(1, r._sum.count ?? 1)),
  }));
  const queued = await prisma.mediaJob.count({ where: { status: "queued" } });
  sections.mediaQueue = { queued };
  if (queued >= 50)
    recs.push("The media-processing queue is long; add a worker or stagger large uploads.");
  if (!recs.length) recs.push("No capacity action is needed this period.");
  const payload = { generatedAt: now.toISOString(), ...sections, recommendations: recs },
    csv = toCsv(["resource", "used_mb", "total_mb", "usage_pct", "days_until_full", "level"], rows),
    row = await prisma.perfReport.create({
      data: {
        kind: "capacity",
        title: `Capacity plan ${now.toISOString().slice(0, 10)}`,
        payload: payload as never,
        csv,
        createdById: actor.id,
      },
    });
  await audit(actor.id, "PERF_REPORT_GENERATED", "PerfReport", row.id, { kind: "capacity" });
  return { id: row.id, ...payload };
}
export async function list(actor: { role: string }, kind = "capacity") {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.perfReport.findMany({
    where: { kind },
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, kind: true, createdAt: true },
    take: 50,
  });
}
export async function get(actor: { role: string }, id: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  return (await prisma.perfReport.findUnique({ where: { id } })) ?? fail(404, "No such report.");
}
