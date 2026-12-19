// A43 CNT045 — citation management: references per lesson with unique keys, formatted as APA, Harvard or IEEE, validated, and rendered as a bibliography.
import { prisma } from "./prisma.js";
import { formatCitation, citationProblems, type CiteInput } from "./a43-cnt-rules.js";
import { mustTeachLesson, mustSeeLesson, fail, type Actor } from "./a43-kit.js";
const asInput = (c: {
  kind: string;
  authors: unknown;
  title: string;
  year: number | null;
  publisher: string | null;
  url: string | null;
  accessedAt: Date | null;
}): CiteInput => ({
  kind: c.kind,
  authors: Array.isArray(c.authors) ? (c.authors as string[]) : [],
  title: c.title,
  year: c.year,
  publisher: c.publisher,
  url: c.url,
  accessedAt: c.accessedAt,
});
export async function add(
  actor: Actor,
  lessonId: string,
  c: {
    citeKey: string;
    kind: string;
    authors: string[];
    title: string;
    year?: number | null;
    publisher?: string | null;
    url?: string | null;
  },
) {
  await mustTeachLesson(actor, lessonId);
  const problems = citationProblems({ ...c });
  if (problems.length) fail(400, problems.join(" "));
  if (
    await prisma.a43Citation.findUnique({
      where: { lessonId_citeKey: { lessonId, citeKey: c.citeKey } },
    })
  )
    fail(409, "That citation key is already used in this lesson.");
  return prisma.a43Citation.create({
    data: {
      lessonId,
      citeKey: c.citeKey,
      kind: c.kind,
      authors: c.authors,
      title: c.title,
      year: c.year ?? null,
      publisher: c.publisher ?? null,
      url: c.url ?? null,
      accessedAt: c.url ? new Date() : null,
      createdById: actor.id,
    },
  });
}
export async function bibliography(
  actor: Actor,
  lessonId: string,
  style: "apa" | "harvard" | "ieee" = "apa",
) {
  await mustSeeLesson(actor, lessonId);
  const rows = await prisma.a43Citation.findMany({ where: { lessonId }, take: 500 });
  const sorted =
    style === "ieee"
      ? rows
      : [...rows].sort((a, b) =>
          formatCitation(asInput(a), style).localeCompare(formatCitation(asInput(b), style)),
        );
  return {
    lessonId,
    style,
    entries: sorted.map((r, i) => ({
      id: r.id,
      key: r.citeKey,
      text: formatCitation(asInput(r), style, i + 1),
    })),
  };
}
export async function resolveInline(actor: Actor, lessonId: string, text: string) {
  await mustSeeLesson(actor, lessonId);
  const rows = await prisma.a43Citation.findMany({ where: { lessonId } });
  const used: string[] = [];
  const missing: string[] = [];
  const out = text.replace(/\[@([\w-]+)\]/g, (_m, k) => {
    const r = rows.find((x) => x.citeKey === k);
    if (!r) {
      missing.push(k);
      return "[?]";
    }
    used.push(k);
    const a = asInput(r).authors[0]?.split(/\s+/).pop() ?? r.title.slice(0, 20);
    return `(${a}, ${r.year ?? "n.d."})`;
  });
  return {
    text: out,
    used: [...new Set(used)],
    missing: [...new Set(missing)],
    uncited: rows.filter((r) => !used.includes(r.citeKey)).map((r) => r.citeKey),
  };
}
export async function remove(actor: Actor, id: string) {
  const c = await prisma.a43Citation.findUnique({ where: { id } });
  if (!c) return fail(404, "Citation not found.");
  await mustTeachLesson(actor, c.lessonId);
  await prisma.a43Citation.delete({ where: { id } });
  return { removed: id };
}
