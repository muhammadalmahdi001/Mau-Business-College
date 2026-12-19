// A41 SRCH007 — course glossary. Trainers add terms (with aliases); everyone in the course searches them by term, alias or words in the definition. Exact term matches come first. Adding a term refreshes the search index.
import { prisma } from "./prisma.js";
import { cleanQuery, indexText, keywordsOf, normalize } from "./a41-srch-rules.js";
import { audit, fail, scopeOf, type Actor } from "./a41-kit.js";
import { canTeachCourse } from "./course-access.js";
export async function add(
  actor: Actor,
  o: { courseId: string | null; term: string; definition: string; aliases?: string[] },
) {
  const term = o.term.trim(),
    def = o.definition.trim();
  if (term.length < 2 || term.length > 80) return fail(400, "A term is 2 to 80 characters.");
  if (def.length < 10 || def.length > 1500)
    return fail(400, "A definition is 10 to 1500 characters.");
  if (
    o.courseId
      ? !(await canTeachCourse(actor, o.courseId)) &&
        !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "PROGRAMME_COORDINATOR"].includes(actor.role)
      : !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "PROGRAMME_COORDINATOR"].includes(actor.role)
  )
    return fail(403, "You can add terms only to courses you teach.");
  const dup = await prisma.glossaryTerm.findFirst({
    where: { courseId: o.courseId, term: { equals: term, mode: "insensitive" } },
  });
  if (dup) return fail(409, "That term is already in the glossary.");
  const row = await prisma.glossaryTerm.create({
    data: {
      courseId: o.courseId,
      term,
      definition: def,
      aliases: (o.aliases ?? [])
        .map((a) => a.trim())
        .filter(Boolean)
        .slice(0, 8),
      createdById: actor.id,
    },
  });
  await prisma.searchIndexEntry.upsert({
    where: { kind_refId: { kind: "glossary", refId: row.id } },
    create: {
      kind: "glossary",
      refId: row.id,
      courseId: row.courseId,
      title: term,
      body: indexText(def),
      keywords: keywordsOf(...(o.aliases ?? [])),
      visibility: row.courseId ? "enrolled" : "public",
    },
    update: {},
  });
  await audit(actor.id, "GLOSSARY_TERM_ADDED", "GlossaryTerm", row.id, { courseId: o.courseId });
  return row;
}
export async function search(actor: Actor, o: { q: string; courseId?: string }) {
  const { q, problem } = cleanQuery(o.q);
  if (problem) return fail(400, problem);
  const scope = await scopeOf(actor),
    n = normalize(q);
  if (o.courseId && !scope.all && !scope.courseIds.includes(o.courseId))
    return fail(403, "That course is not one of yours.");
  const where = {
    OR: [
      { term: { contains: q, mode: "insensitive" as const } },
      { definition: { contains: q, mode: "insensitive" as const } },
    ],
    ...(o.courseId ? { courseId: o.courseId } : {}),
    ...(scope.all
      ? {}
      : { AND: [{ OR: [{ courseId: null }, { courseId: { in: scope.courseIds } }] }] }),
  };
  const rows = await prisma.glossaryTerm.findMany({ where, take: 200 });
  const aliasHits = await prisma.glossaryTerm.findMany({
    where: {
      ...(o.courseId ? { courseId: o.courseId } : {}),
      ...(scope.all ? {} : { OR: [{ courseId: null }, { courseId: { in: scope.courseIds } }] }),
    },
    take: 800,
  });
  const all = new Map(rows.map((r) => [r.id, r]));
  for (const r of aliasHits)
    if (((r.aliases as string[]) ?? []).some((a) => normalize(a) === n)) all.set(r.id, r);
  const rank = (r: { term: string; aliases: unknown }) =>
    normalize(r.term) === n
      ? 0
      : ((r.aliases as string[]) ?? []).some((a) => normalize(a) === n)
        ? 1
        : normalize(r.term).startsWith(n)
          ? 2
          : normalize(r.term).includes(n)
            ? 3
            : 4;
  return {
    q,
    results: [...all.values()]
      .sort((a, b) => rank(a) - rank(b) || a.term.localeCompare(b.term))
      .slice(0, 50)
      .map((r) => ({
        id: r.id,
        term: r.term,
        definition: r.definition,
        aliases: r.aliases,
        courseId: r.courseId,
        match: ["term", "alias", "prefix", "contains", "definition"][rank(r)],
      })),
  };
}
