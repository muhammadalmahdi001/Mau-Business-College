// A36 LIB — shared by the library services: load a resource, find-or-create its LibraryResourceMeta, and the single policy pass the OLD catalogue paths (redactForUser, create, update) call: approval gate (LIB029), availability (LIB024/028), download policy (LIB034), licence notice (LIB035), identifier uniqueness (LIB013).
import { prisma } from "./prisma.js";
import { fail, settingOn } from "./a35-kit.js";
import {
  LIBRARY_STAFF,
  canonicalIds,
  identifierProblems,
  mayDownload,
  noticeText,
  visibleToLearners,
  parsePublicationDate,
} from "./a36-lib-rules.js";
export type Actor = { id: string; role: string };
export const isStaff = (role: string) => LIBRARY_STAFF.includes(role);
export const staffOnly = (a: Actor) => {
  if (!isStaff(a.role)) fail(403, "Only library staff can do this.");
};
export const resourceOf = async (id: string) =>
  (await prisma.libraryResource.findUnique({ where: { id } })) ?? fail(404, "Resource not found.");
export async function metaOfResource(resourceId: string) {
  const m = await prisma.libraryResourceMeta.findUnique({ where: { resourceId } });
  if (m) return m;
  return prisma.libraryResourceMeta
    .create({ data: { resourceId } })
    .catch(async () => (await prisma.libraryResourceMeta.findUnique({ where: { resourceId } }))!);
}
export const touchMeta = () => ({ updatedAt: new Date() });
/** Before create/update: refuse an ISBN, DOI or handle another resource already carries. */
export async function assertIdentifiersFree(
  ids: { isbn?: string | null; doi?: string | null; handle?: string | null },
  exceptResourceId?: string,
) {
  const bad = identifierProblems(ids);
  if (bad.length) fail(400, bad.join(" "));
  const c = canonicalIds(ids);
  for (const k of ["isbn", "doi", "handle"] as const)
    if (c[k]) {
      const other = await prisma.libraryResourceMeta.findFirst({
        where: {
          [k]: c[k],
          ...(exceptResourceId ? { resourceId: { not: exceptResourceId } } : {}),
        },
        select: { resourceId: true },
      });
      if (other)
        fail(409, `Another resource already uses this ${k.toUpperCase()} (${other.resourceId}).`);
    }
}
/** After create/update: copy identifiers, edition and date out of the resource into the indexed meta row; new resources start in review when the college has switched approval on. */
export async function syncMeta(resource: { id: string; metadata: unknown }, created = false) {
  const md = (resource.metadata ?? {}) as Record<string, string>;
  const c = canonicalIds({ isbn: md.isbn, doi: md.doi, handle: md.handle });
  const pub = md.publicationDate
    ? parsePublicationDate(md.publicationDate)
    : md.year && /^\d{4}$/.test(md.year)
      ? parsePublicationDate(md.year)
      : null;
  const m = await metaOfResource(resource.id);
  const data = {
    isbn: c.isbn,
    doi: c.doi,
    handle: c.handle,
    edition: md.edition?.slice(0, 40) ?? null,
    publicationDate: pub,
    ...touchMeta(),
  };
  const approval = created && (await settingOn("library.requireApproval")) ? "draft" : undefined;
  return prisma.libraryResourceMeta.update({
    where: { id: m.id },
    data: { ...data, ...(approval ? { approvalStatus: approval } : {}) },
  });
}
type Row = {
  id: string;
  fileUrl?: string | null;
  externalUrl?: string | null;
  content?: string | null;
};
/** The policy pass for lists of resources shown to a reader. */
export async function applyLibraryPolicies<T extends Row>(
  user: Actor,
  rows: T[],
): Promise<
  (T & { licenceNotice?: string | null; downloadAllowed?: boolean; availability?: string })[]
> {
  if (!rows.length) return rows;
  const now = new Date();
  const metas = new Map(
    (
      await prisma.libraryResourceMeta.findMany({
        where: { resourceId: { in: rows.map((r) => r.id) } },
      })
    ).map((m) => [m.resourceId, m]),
  );
  const out = [];
  for (const r of rows) {
    const m = metas.get(r.id);
    if (m && !visibleToLearners(m.approvalStatus) && !isStaff(user.role)) continue;
    const dl = m ? mayDownload(m.downloadPolicy, user.role) : true;
    const expired = m?.licenceExpiresAt && m.licenceExpiresAt <= now && !isStaff(user.role);
    out.push({
      ...r,
      ...(m && (!dl || expired) ? { fileUrl: null } : {}),
      ...(expired ? { externalUrl: null } : {}),
      downloadAllowed: dl && !expired,
      availability: m?.availability ?? "unknown",
      licenceNotice: m ? noticeText(m, now) : null,
    });
  }
  return out;
}
