// A36 LIB008 — licensed-database integration. Staff register the college's subscription databases (name + address); learners launch them through the library's authenticating proxy (EZproxy-style "login?url=" link) so off-campus access works under the licence. Each launch is counted for licence-usage reporting. NOT run against a live proxy here — no outside network in the sandbox.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { proxyLaunchUrl } from "./a36-lib-rules.js";
import { staffOnly, resourceOf, type Actor } from "./library-policy-core.js";
import { providerOf } from "./library-provider-core.js";
import { noticeFor } from "./licence-notice-service.js";
export async function launchUrlFor(actor: Actor, resourceId: string) {
  const r = await resourceOf(resourceId);
  if (r.licence !== "licensed" || !r.externalUrl)
    return fail(400, "This resource isn't a licensed database.");
  const n = await noticeFor(resourceId);
  if (n.state === "expired") return fail(410, "The licence for this database has expired.");
  const p = await providerOf("licensed_db").catch(() => null);
  const url = p ? proxyLaunchUrl(p.baseUrl, r.externalUrl) : r.externalUrl;
  await prisma.libraryUsageEvent.create({
    data: { resourceId, userId: actor.id, action: "checkout" },
  });
  return { url, viaProxy: !!p, notice: n.notice };
}
export async function databaseUsage(actor: Actor, days = 90) {
  staffOnly(actor);
  const since = new Date(Date.now() - days * 86_400_000);
  const dbs = await prisma.libraryResource.findMany({
    where: { licence: "licensed", externalUrl: { not: null } },
    select: { id: true, title: true },
    take: 300,
  });
  const g = await prisma.libraryUsageEvent.groupBy({
    by: ["resourceId"],
    where: {
      resourceId: { in: dbs.map((d) => d.id) },
      action: "checkout",
      occurredAt: { gte: since },
    },
    _count: { _all: true },
  });
  const c = new Map(g.map((x) => [x.resourceId, x._count._all]));
  await audit(actor.id, "LIBRARY_DB_USAGE_VIEWED", "LibraryResource", "all");
  return dbs
    .map((d) => ({ resourceId: d.id, title: d.title, launches: c.get(d.id) ?? 0 }))
    .sort((a, b) => b.launches - a.launches);
}
