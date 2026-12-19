// A41 SRCH025 — search service health. A probe times a real query against the index, counts indexed and drifting entries and checks how fresh the last index run is; the result (ok / degraded / down) is stored, and degraded or down notifies the ICT admins once per hour. `history` shows the trend.
import { prisma } from "./prisma.js";
import { healthStatus } from "./a41-srch-rules.js";
import { staleCount } from "./search-index-update-service.js";
import { activeUsersWithRole, audit, mustBeRole, notify, type Actor } from "./a41-kit.js";
const VIEW = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"];
export async function probe(actor: Actor | null, now = new Date()) {
  if (actor) mustBeRole(actor, VIEW);
  const t0 = Date.now();
  let probeOk = true,
    indexed = 0,
    detail: Record<string, unknown> = {};
  try {
    indexed = await prisma.searchIndexEntry.count();
    await prisma.searchIndexEntry.findFirst({
      where: { title: { contains: "a", mode: "insensitive" } },
      select: { id: true },
    });
  } catch (e) {
    probeOk = false;
    detail = { error: (e as Error).message.slice(0, 200) };
  }
  const probeMs = Date.now() - t0,
    last = await prisma.searchIndexRun
      .findFirst({ orderBy: { startedAt: "desc" } })
      .catch(() => null);
  let stale = 0;
  if (probeOk) {
    try {
      const d = await staleCount();
      stale = d.reduce((n, x) => n + x.drift, 0);
      detail = { ...detail, drift: d.filter((x) => x.drift) };
    } catch {
      /* drift is best effort */
    }
  }
  const status = healthStatus({
    indexed,
    stale,
    lastRunAt: last?.startedAt ?? null,
    now,
    maxAgeHours: 24,
    probeMs,
    probeOk,
  });
  const row = await prisma.searchHealthCheck.create({
    data: {
      status,
      latencyMs: probeMs,
      indexedCount: indexed,
      staleCount: stale,
      detail: detail as object,
      checkedAt: now,
    },
  });
  if (status !== "ok") {
    const recent = await prisma.searchHealthCheck.count({
      where: {
        status: { not: "ok" },
        checkedAt: { gte: new Date(now.getTime() - 3_600_000) },
        id: { not: row.id },
      },
    });
    if (!recent)
      for (const id of await activeUsersWithRole("ICT_ADMIN", 5))
        await notify(
          id,
          `Search service ${status}`,
          `Search was ${status}: ${indexed} entries, ${stale} out of date, ${probeMs} ms. Open the search health screen.`,
        );
  }
  if (actor) await audit(actor.id, "SEARCH_HEALTH_PROBED", "SearchHealthCheck", row.id, { status });
  return row;
}
export async function history(actor: Actor, n = 48) {
  mustBeRole(actor, VIEW);
  const rows = await prisma.searchHealthCheck.findMany({
    orderBy: { checkedAt: "desc" },
    take: Math.min(n, 500),
  });
  const ok = rows.filter((r) => r.status === "ok").length;
  return {
    latest: rows[0] ?? null,
    okPct: rows.length ? Math.round((ok / rows.length) * 1000) / 10 : null,
    rows,
  };
}
