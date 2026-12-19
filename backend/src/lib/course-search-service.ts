// A41 SRCH002 — course search. Looks at the live Course table (not only the index), limited to published courses for learners and to taught courses for trainers; filters by programme and trainer; ranks title matches above description matches.
import { prisma } from "./prisma.js";
import { normalize, scoreEntry, tokenize, type Entry } from "./a41-srch-rules.js";
import { loadSynonyms, loadWeights } from "./search-engine-kit.js";
import { cleanQuery } from "./a41-srch-rules.js";
import { fail, scopeOf, pageOf, type Actor } from "./a41-kit.js";
export async function search(
  actor: Actor,
  o: { q: string; programmeId?: string; trainerId?: string; onlyMine?: boolean; page?: number },
) {
  const { q, problem } = cleanQuery(o.q);
  if (problem) return fail(400, problem);
  const scope = await scopeOf(actor),
    tokens = tokenize(q);
  const where: Record<string, unknown> = {
    ...(o.programmeId ? { unit: { programmeId: o.programmeId } } : {}),
    ...(o.trainerId ? { trainerId: o.trainerId } : {}),
  };
  if (!scope.all) where.id = { in: scope.courseIds };
  if (!scope.staff) where.publishedAt = { not: null };
  if (scope.all && o.onlyMine) fail(400, "Only-mine applies to learners and trainers.");
  const courses = await prisma.course.findMany({
    where,
    take: 600,
    select: {
      id: true,
      title: true,
      description: true,
      publishedAt: true,
      unit: { select: { code: true, title: true, programme: { select: { name: true } } } },
      trainer: { select: { fullName: true } },
    },
  });
  const [syn, weights] = await Promise.all([loadSynonyms(), loadWeights()]),
    now = new Date();
  const rows = courses
    .map((c) => {
      const e: Entry = {
        kind: "course",
        refId: c.id,
        courseId: c.id,
        title: c.title,
        body: `${c.description ?? ""} ${c.unit.title}`,
        keywords: `${c.unit.code} ${c.unit.programme.name} ${c.trainer?.fullName ?? ""}`,
        visibility: "enrolled",
        updatedAt: c.publishedAt ?? now,
      };
      return { c, s: scoreEntry(e, tokens, syn, weights, now, normalize(q)) };
    })
    .filter((x) => x.s)
    .sort((a, b) => b.s!.score - a.s!.score || a.c.title.localeCompare(b.c.title));
  const pg = pageOf(o.page, 20);
  return {
    q,
    total: rows.length,
    page: pg.page,
    results: rows
      .slice(pg.skip, pg.skip + pg.take)
      .map(({ c, s }) => ({
        courseId: c.id,
        title: c.title,
        unitCode: c.unit.code,
        unitTitle: c.unit.title,
        programme: c.unit.programme.name,
        trainer: c.trainer?.fullName ?? null,
        published: !!c.publishedAt,
        score: s!.score,
      })),
  };
}
