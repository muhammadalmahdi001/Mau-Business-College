// A36 LIB024 — resource availability checks. Probes each resource's external link (HEAD, then GET on 405) with a short timeout, records available / unavailable / unknown with the status code, and tells library staff when a resource goes down; a weekly sweep rechecks stale ones. Private-network addresses are never probed.
import { prisma } from "./prisma.js";
import { audit, notify, activeUsersWithRole } from "./a35-kit.js";
import { classifyProbe, isProbeable, needsRecheck } from "./a36-lib-rules.js";
import {
  metaOfResource,
  resourceOf,
  staffOnly,
  touchMeta,
  type Actor,
} from "./library-policy-core.js";
import { announceAvailable } from "./library-availability-notification-service.js";
async function probe(url: string): Promise<{ status: number | null; error: string | null }> {
  const go = async (method: string) => {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), 8000);
    try {
      const r = await fetch(url, { method, redirect: "follow", signal: ac.signal });
      return { status: r.status, error: null as string | null };
    } catch (e) {
      return {
        status: null,
        error: (e as Error).name === "AbortError" ? "timed out" : (e as Error).message,
      };
    } finally {
      clearTimeout(t);
    }
  };
  let r = await go("HEAD");
  if (r.status === 405 || r.status === 403) r = await go("GET");
  return r;
}
export async function checkResource(resourceId: string, actorId: string | null = null) {
  const r = await resourceOf(resourceId);
  const m = await metaOfResource(resourceId);
  const url = r.externalUrl;
  if (!isProbeable(url)) {
    await prisma.libraryResourceMeta.update({
      where: { id: m.id },
      data: { lastCheckedAt: new Date(), ...touchMeta() },
    });
    return {
      resourceId,
      availability: m.availability,
      note: url ? "Not probed (private address)." : "No external link to check.",
    };
  }
  const p = await probe(url!);
  const state = classifyProbe(p.status, p.error);
  const was = m.availability;
  await prisma.libraryResourceMeta.update({
    where: { id: m.id },
    data: {
      availability: state,
      lastCheckedAt: new Date(),
      lastStatusCode: p.status,
      ...touchMeta(),
    },
  });
  if (state === "unavailable" && was !== "unavailable") {
    await audit(actorId, "LIBRARY_RESOURCE_UNAVAILABLE", "LibraryResource", resourceId, {
      status: p.status,
      error: p.error,
    });
    for (const id of await activeUsersWithRole("LIBRARIAN", 5))
      await notify(
        id,
        "Library link is down",
        `"${r.title}" can't be reached (${p.status ?? p.error}).`,
      );
  }
  if (state === "available" && was === "unavailable") await announceAvailable(resourceId);
  return { resourceId, availability: state, statusCode: p.status, error: p.error };
}
export async function checkAll(actor: Actor, limit = 50) {
  staffOnly(actor);
  return availabilitySweep(limit, true);
}
export async function availabilitySweep(limit = 40, force = false, now = new Date()) {
  const rows = await prisma.libraryResource.findMany({
    where: { externalUrl: { not: null } },
    select: { id: true },
    take: 1000,
  });
  const metas = new Map(
    (
      await prisma.libraryResourceMeta.findMany({
        where: { resourceId: { in: rows.map((r) => r.id) } },
      })
    ).map((m) => [m.resourceId, m]),
  );
  const due = rows
    .filter((r) => force || needsRecheck(metas.get(r.id)?.lastCheckedAt ?? null, now))
    .slice(0, limit);
  const out = [];
  for (const r of due)
    out.push(
      await checkResource(r.id).catch((e) => ({
        resourceId: r.id,
        availability: "unknown",
        error: (e as Error).message,
      })),
    );
  return {
    checked: out.length,
    unavailable: out.filter((o) => o.availability === "unavailable").length,
  };
}
export async function availabilityReport(actor: Actor) {
  staffOnly(actor);
  const down = await prisma.libraryResourceMeta.findMany({
    where: { availability: "unavailable" },
    orderBy: { lastCheckedAt: "desc" },
    take: 200,
  });
  const res = new Map(
    (
      await prisma.libraryResource.findMany({
        where: { id: { in: down.map((d) => d.resourceId) } },
        select: { id: true, title: true, externalUrl: true },
      })
    ).map((r) => [r.id, r]),
  );
  return down.map((d) => ({
    resourceId: d.resourceId,
    title: res.get(d.resourceId)?.title,
    url: res.get(d.resourceId)?.externalUrl,
    lastStatusCode: d.lastStatusCode,
    lastCheckedAt: d.lastCheckedAt,
  }));
}
let timer: NodeJS.Timeout | null = null;
export function startAvailabilitySweep(): boolean {
  if (timer || process.env.LIBRARY_AVAILABILITY_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void availabilitySweep().catch((e) => console.error("[library-availability]", e)),
    6 * 3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopAvailabilitySweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
