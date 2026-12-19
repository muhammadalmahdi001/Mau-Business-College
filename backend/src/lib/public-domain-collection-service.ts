// A38 LIB042 — public-domain collections. The library curates items (books, maps, data sets, images) that are free to use: each has a licence from a fixed list (public domain, CC0, CC BY, CC BY-SA,
// CC BY-NC, open-government), an https source and a subject. Items needing attribution show the credit line. Duplicates by address are refused; learners search by subject, licence or text.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { OPEN_LICENCES, licenceProblem, needsAttribution } from "./a38-lib-rules.js";
const CURATORS = ["LIBRARIAN", "SUPER_ADMIN", "QA_OFFICER"];
export async function add(
  actor: { id: string; role: string },
  i: {
    title: string;
    creator: string;
    licence: string;
    sourceUrl: string;
    subject: string;
    year?: number;
  },
) {
  if (!CURATORS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = licenceProblem(i.licence, i.sourceUrl, i.title);
  if (bad) return fail(400, bad);
  if (i.creator.trim().length < 2 || i.subject.trim().length < 2)
    return fail(400, "Give the creator and subject.");
  if (await prisma.publicDomainItem.findUnique({ where: { sourceUrl: i.sourceUrl } }))
    return fail(409, "That source is already in the collection.");
  const row = await prisma.publicDomainItem.create({
    data: {
      title: i.title.trim(),
      creator: i.creator.trim(),
      licence: i.licence,
      sourceUrl: i.sourceUrl,
      subject: i.subject.trim().toLowerCase(),
      year: i.year ?? null,
      addedById: actor.id,
    },
  });
  await audit(actor.id, "PUBLIC_DOMAIN_ITEM_ADDED", "PublicDomainItem", row.id, {
    licence: i.licence,
  });
  return row;
}
export async function remove(actor: { id: string; role: string }, id: string) {
  if (!CURATORS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.publicDomainItem.deleteMany({ where: { id } });
  return r.count ? { removed: id } : fail(404, "No such item.");
}
export async function search(o: { q?: string; subject?: string; licence?: string; page?: number }) {
  const take = 25,
    rows = await prisma.publicDomainItem.findMany({
      where: {
        ...(o.subject ? { subject: o.subject.toLowerCase() } : {}),
        ...(o.licence ? { licence: o.licence } : {}),
        ...(o.q
          ? {
              OR: [
                { title: { contains: o.q, mode: "insensitive" } },
                { creator: { contains: o.q, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: { title: "asc" },
      skip: ((o.page ?? 1) - 1) * take,
      take,
    });
  return rows.map((r) => ({
    ...r,
    credit: needsAttribution(r.licence)
      ? `${r.title} by ${r.creator}${r.year ? ` (${r.year})` : ""}, licence ${r.licence.toUpperCase()}, ${r.sourceUrl}`
      : null,
  }));
}
export async function facets() {
  const [subjects, licences] = await Promise.all([
    prisma.publicDomainItem.groupBy({
      by: ["subject"],
      _count: { _all: true },
      orderBy: { subject: "asc" },
      take: 100,
    }),
    prisma.publicDomainItem.groupBy({ by: ["licence"], _count: { _all: true } }),
  ]);
  return {
    subjects: subjects.map((s) => ({ subject: s.subject, n: s._count._all })),
    licences: licences.map((l) => ({ licence: l.licence, n: l._count._all })),
    allowedLicences: OPEN_LICENCES,
  };
}
