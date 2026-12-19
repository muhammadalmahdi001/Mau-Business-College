// A36 LIB002/003/005/008/027 — registry of outside providers (the address is stored; any secret lives in an environment variable NAMED here, never in the database).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { providerProblem } from "./a36-lib-rules.js";
import { staffOnly, type Actor } from "./library-policy-core.js";
export async function saveProvider(
  actor: Actor,
  p: { kind: string; name: string; baseUrl: string; secretEnv?: string | null; enabled?: boolean },
) {
  staffOnly(actor);
  const bad = providerProblem(p);
  if (bad) return fail(400, bad);
  if (p.secretEnv && !/^[A-Z][A-Z0-9_]{2,60}$/.test(p.secretEnv))
    return fail(400, "Give the NAME of an environment variable, e.g. LIB_PROVIDER_KEY.");
  const cur = await prisma.libraryProvider.findFirst({ where: { kind: p.kind, name: p.name } });
  const data = {
    baseUrl: p.baseUrl.trim(),
    secretEnv: p.secretEnv ?? null,
    enabled: p.enabled ?? true,
    updatedById: actor.id,
  };
  const row = cur
    ? await prisma.libraryProvider.update({ where: { id: cur.id }, data })
    : await prisma.libraryProvider.create({ data: { kind: p.kind, name: p.name.trim(), ...data } });
  await audit(actor.id, "LIBRARY_PROVIDER_SAVED", "LibraryProvider", row.id, { kind: p.kind });
  return row;
}
export const listProviders = async (actor: Actor, kind?: string) => {
  staffOnly(actor);
  return prisma.libraryProvider.findMany({
    where: kind ? { kind } : {},
    orderBy: { name: "asc" },
    take: 100,
  });
};
export async function providerOf(kind: string, id?: string) {
  const p = id
    ? await prisma.libraryProvider.findUnique({ where: { id } })
    : await prisma.libraryProvider.findFirst({ where: { kind, enabled: true } });
  if (!p || p.kind !== kind || !p.enabled)
    return fail(404, `No enabled ${kind} provider is configured.`);
  return p;
}
export const markSync = (id: string, status: string) =>
  prisma.libraryProvider
    .update({ where: { id }, data: { lastSyncAt: new Date(), lastStatus: status.slice(0, 200) } })
    .catch(() => undefined);
export async function getText(
  url: string,
  headers: Record<string, string> = {},
  ms = 10_000,
): Promise<string> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(url, { headers, signal: ac.signal });
    if (!r.ok)
      throw Object.assign(new Error(`The provider answered HTTP ${r.status}.`), { status: 502 });
    return await r.text();
  } catch (e) {
    if ((e as { status?: number }).status) throw e;
    throw Object.assign(new Error(`The provider can't be reached: ${(e as Error).message}`), {
      status: 502,
    });
  } finally {
    clearTimeout(t);
  }
}
