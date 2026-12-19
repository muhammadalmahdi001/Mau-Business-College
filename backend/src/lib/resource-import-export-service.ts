// A36 LIB039 — resource import and export. Librarians upload a CSV of resources: a dry run validates every row (types, licence, link, ISBN/DOI check digits, repeats in the file, repeats already in the catalogue) and reports row by row; the commit creates only the valid rows. Export writes the catalogue to CSV (formula-injection safe).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { RESOURCE_COLS, parseResourceCsv, toCsv } from "./a36-lib-rules.js";
import { canonicalIds } from "./a36-lib-rules.js";
import { staffOnly, syncMeta, type Actor } from "./library-policy-core.js";
import { announceNewInSubject } from "./library-availability-notification-service.js";
async function analyse(text: string, now: Date) {
  const p = parseResourceCsv(text, now);
  if (p.error) return fail(400, p.error);
  const isbns = p.rows
    .map((r) => canonicalIds({ isbn: r.data.isbn || null }).isbn)
    .filter(Boolean) as string[];
  const dois = p.rows
    .map((r) => canonicalIds({ doi: r.data.doi || null }).doi)
    .filter(Boolean) as string[];
  const clash = await prisma.libraryResourceMeta.findMany({
    where: { OR: [{ isbn: { in: isbns } }, { doi: { in: dois } }] },
    select: { isbn: true, doi: true },
  });
  const ci = new Set(clash.map((c) => c.isbn).filter(Boolean)),
    cd = new Set(clash.map((c) => c.doi).filter(Boolean));
  return p.rows.map((r) => {
    const c = canonicalIds({ isbn: r.data.isbn || null, doi: r.data.doi || null });
    const errors = [...r.errors];
    if (c.isbn && ci.has(c.isbn)) errors.push("This ISBN is already in the catalogue.");
    if (c.doi && cd.has(c.doi)) errors.push("This DOI is already in the catalogue.");
    return { ...r, errors };
  });
}
export async function previewImport(actor: Actor, csv: string, now = new Date()) {
  staffOnly(actor);
  const rows = await analyse(csv, now);
  const bad = rows.filter((r) => r.errors.length);
  return {
    rows: rows.length,
    valid: rows.length - bad.length,
    invalid: bad.length,
    problems: bad
      .slice(0, 100)
      .map((r) => ({ line: r.line, title: r.data.title, errors: r.errors })),
  };
}
export async function commitImport(actor: Actor, csv: string, now = new Date()) {
  staffOnly(actor);
  const rows = await analyse(csv, now);
  const good = rows.filter((r) => !r.errors.length);
  let created = 0;
  for (const r of good) {
    const d = r.data;
    const md: Record<string, string> = {};
    const c = canonicalIds({ isbn: d.isbn || null, doi: d.doi || null });
    if (c.isbn) md.isbn = c.isbn;
    if (c.doi) md.doi = c.doi;
    if (d.edition) md.edition = d.edition;
    if (d.publicationDate) md.publicationDate = d.publicationDate;
    if (d.year) md.year = d.year;
    const res = await prisma.libraryResource.create({
      data: {
        title: d.title,
        author: d.author || null,
        type: d.type,
        subject: d.subject || null,
        licence: d.licence || null,
        externalUrl: d.externalUrl || null,
        metadata: Object.keys(md).length ? md : undefined,
      },
    });
    await syncMeta(res, true);
    await announceNewInSubject(res).catch(() => undefined);
    created++;
  }
  await audit(actor.id, "LIBRARY_IMPORT", "LibraryResource", "csv", {
    created,
    skipped: rows.length - created,
  });
  return {
    created,
    skipped: rows.length - created,
    problems: rows
      .filter((r) => r.errors.length)
      .slice(0, 100)
      .map((r) => ({ line: r.line, errors: r.errors })),
  };
}
export async function exportCatalogue(actor: Actor, type?: string) {
  staffOnly(actor);
  const rows = await prisma.libraryResource.findMany({
    where: type ? { type } : {},
    orderBy: { title: "asc" },
    take: 20_000,
  });
  const flat = rows.map((r) => {
    const md = (r.metadata ?? {}) as Record<string, string>;
    return {
      title: r.title,
      author: r.author,
      type: r.type,
      subject: r.subject,
      licence: r.licence,
      externalUrl: r.externalUrl,
      isbn: md.isbn,
      doi: md.doi,
      edition: md.edition,
      publicationDate: md.publicationDate,
      year: md.year,
    };
  });
  await audit(actor.id, "LIBRARY_EXPORT", "LibraryResource", "csv", { rows: flat.length });
  return {
    filename: `library-catalogue-${new Date().toISOString().slice(0, 10)}.csv`,
    csv: toCsv(RESOURCE_COLS, flat),
    rows: flat.length,
  };
}
export const importTemplate = () => ({
  filename: "library-import-template.csv",
  csv: toCsv(RESOURCE_COLS, [
    {
      title: "Intro to Machine Design",
      author: "Khurmi, R.S.",
      type: "ebook",
      subject: "Mechanical engineering",
      licence: "licensed",
      externalUrl: "https://example.org/book",
      isbn: "9780198506119",
      edition: "2nd",
      year: "2019",
    },
  ]),
});
