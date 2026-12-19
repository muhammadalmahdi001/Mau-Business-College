// A41 REL012 — post-deployment smoke tests. Calls a fixed list of real endpoints on the target base URL (liveness, readiness with the database, and three protected routes that must refuse anonymous callers), times each one, evaluates status and speed against the expectations, stores the run against the release and environment, and writes a deployment audit record. A failed run notifies the ICT administrators.
import { prisma } from "./prisma.js";
import { SMOKE_CHECKS, evaluateSmoke } from "./a41-rel-rules.js";
import { activeUsersWithRole, fail, notify, type Actor } from "./a41-kit.js";
import { mustManage, mustRead } from "./release-kit.js";
import { append } from "./deployment-audit-record-service.js";
export async function probe(baseUrl: string, fetcher: typeof fetch = fetch) {
  const out = [];
  for (const c of SMOKE_CHECKS) {
    const t0 = Date.now();
    try {
      const r = await fetcher(baseUrl.replace(/\/$/, "") + c.path, {
        method: c.method,
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
      });
      out.push({ name: c.name, status: r.status, ms: Date.now() - t0 });
    } catch (e) {
      out.push({
        name: c.name,
        status: null,
        ms: Date.now() - t0,
        error: (e as Error).message.slice(0, 120),
      });
    }
  }
  return out;
}
export async function run(
  actor: Actor,
  o: { environment: string; releaseId?: string; baseUrl?: string },
  fetcher: typeof fetch = fetch,
) {
  mustManage(actor);
  const base =
    o.baseUrl ??
    process.env.SMOKE_BASE_URL ??
    process.env.APP_BASE_URL ??
    `http://127.0.0.1:${process.env.PORT ?? 4000}`;
  if (!/^https?:\/\//.test(base))
    return fail(400, "The base URL must start with http:// or https://.");
  if (o.environment === "production" && /127\.0\.0\.1|localhost/.test(base))
    return fail(400, "Give the real production address, not localhost.");
  const t0 = Date.now(),
    results = await probe(base, fetcher),
    ev = evaluateSmoke(results),
    row = await prisma.smokeTestRun.create({
      data: {
        environment: o.environment,
        releaseId: o.releaseId ?? null,
        baseUrl: base,
        checks: ev.rows as object,
        passed: ev.passed,
        durationMs: Date.now() - t0,
        runById: actor.id,
      },
    });
  await append(actor.id, ev.passed ? "SMOKE_PASSED" : "SMOKE_FAILED", {
    releaseId: o.releaseId,
    environment: o.environment,
    detail: { failed: ev.rows.filter((r) => !r.ok).map((r) => r.name) },
  });
  if (!ev.passed)
    for (const id of await activeUsersWithRole("ICT_ADMIN", 5))
      await notify(
        id,
        `Smoke tests failed on ${o.environment}`,
        ev.rows
          .filter((r) => !r.ok)
          .map((r) => `${r.name}: ${r.reason}`)
          .join("; ")
          .slice(0, 400),
      );
  return { id: row.id, passed: ev.passed, rows: ev.rows, durationMs: row.durationMs };
}
export async function history(actor: Actor, environment?: string) {
  mustRead(actor);
  return prisma.smokeTestRun.findMany({
    where: environment ? { environment } : {},
    orderBy: { createdAt: "desc" },
    take: 30,
  });
}
