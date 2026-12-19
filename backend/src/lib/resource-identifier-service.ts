// A36 LIB013 — ISBN, DOI and persistent-handle support: check digits validated, duplicates across the catalogue refused, resolver links generated, and a lookup by identifier.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { canonicalIds, resolverLinks } from "./a36-lib-rules.js";
import {
  assertIdentifiersFree,
  resourceOf,
  staffOnly,
  syncMeta,
  metaOfResource,
  type Actor,
} from "./library-policy-core.js";
import { snapshotResource } from "./resource-version-service.js";
export async function setIdentifiers(
  actor: Actor,
  resourceId: string,
  ids: { isbn?: string | null; doi?: string | null; handle?: string | null },
) {
  staffOnly(actor);
  const r = await resourceOf(resourceId);
  await assertIdentifiersFree(ids, resourceId);
  await snapshotResource(actor, r, "Identifiers changed");
  const md = { ...((r.metadata ?? {}) as Record<string, string>) };
  const c = canonicalIds(ids);
  for (const k of ["isbn", "doi", "handle"] as const)
    if (ids[k] !== undefined) c[k] ? (md[k] = c[k]!) : delete md[k];
  const u = await prisma.libraryResource.update({
    where: { id: resourceId },
    data: { metadata: md },
  });
  await syncMeta(u);
  await audit(actor.id, "LIBRARY_IDENTIFIERS_SET", "LibraryResource", resourceId);
  return { id: resourceId, ...canonicalIds(md), links: resolverLinks(md) };
}
export async function findByIdentifier(kind: string, value: string) {
  if (!["isbn", "doi", "handle"].includes(kind))
    return fail(400, "Look up by isbn, doi or handle.");
  const c = canonicalIds({ [kind]: value } as never)[kind as "isbn"];
  if (!c) return fail(400, "Give the identifier.");
  const m = await prisma.libraryResourceMeta.findFirst({ where: { [kind]: c } });
  if (!m) return { found: false };
  const r = await resourceOf(m.resourceId);
  return {
    found: true,
    id: r.id,
    title: r.title,
    links: resolverLinks({ isbn: m.isbn, doi: m.doi, handle: m.handle }),
  };
}
export async function identifiersOf(resourceId: string) {
  const m = await metaOfResource(resourceId);
  return { isbn: m.isbn, doi: m.doi, handle: m.handle, links: resolverLinks(m) };
}
