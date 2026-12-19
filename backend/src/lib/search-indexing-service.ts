// A41 SRCH014 — search indexing. Builds `SearchIndexEntry` rows from courses, published lessons, published assignments, discussion posts, glossary terms and library resources, in chunks, recording each build. Only people with the admin role can start a rebuild; everyone-else reads stats.
import { prisma } from "./prisma.js";
import { indexText, keywordsOf } from "./a41-srch-rules.js";
import { audit, chunk, mustBeRole, type Actor } from "./a41-kit.js";
export type Row = {
  kind: string;
  refId: string;
  courseId: string | null;
  unitId?: string | null;
  title: string;
  body: string;
  keywords: string;
  visibility: string;
};
const upsertRows = async (rows: Row[]) => {
  let n = 0;
  for (const part of chunk(rows, 100)) {
    await prisma.$transaction(
      part.map((r) =>
        prisma.searchIndexEntry.upsert({
          where: { kind_refId: { kind: r.kind, refId: r.refId } },
          create: { ...r, updatedAt: new Date() },
          update: {
            courseId: r.courseId,
            unitId: r.unitId ?? null,
            title: r.title,
            body: r.body,
            keywords: r.keywords,
            visibility: r.visibility,
            updatedAt: new Date(),
          },
        }),
      ),
    );
    n += part.length;
  }
  return n;
};
export const collect = {
  async course() {
    const rows = await prisma.course.findMany({
      take: 5000,
      select: {
        id: true,
        title: true,
        description: true,
        publishedAt: true,
        unitId: true,
        unit: { select: { code: true, title: true, programme: { select: { name: true } } } },
        trainer: { select: { fullName: true } },
      },
    });
    return rows.map(
      (c): Row => ({
        kind: "course",
        refId: c.id,
        courseId: c.id,
        unitId: c.unitId,
        title: c.title,
        body: indexText(`${c.description ?? ""} ${c.unit.title}`),
        keywords: keywordsOf(c.unit.code, c.unit.programme.name, c.trainer?.fullName),
        visibility: c.publishedAt ? "public" : "staff",
      }),
    );
  },
  async lesson() {
    const rows = await prisma.lesson.findMany({
      where: { isPublished: true },
      take: 20000,
      select: {
        id: true,
        title: true,
        contentBody: true,
        module: { select: { courseId: true, title: true } },
      },
    });
    return rows.map(
      (l): Row => ({
        kind: "lesson",
        refId: l.id,
        courseId: l.module.courseId,
        title: l.title,
        body: indexText(l.contentBody),
        keywords: keywordsOf(l.module.title),
        visibility: "enrolled",
      }),
    );
  },
  async assignment() {
    const rows = await prisma.assignment.findMany({
      where: { status: "PUBLISHED" },
      take: 10000,
      select: {
        id: true,
        title: true,
        instructions: true,
        courseId: true,
        course: { select: { title: true } },
      },
    });
    return rows.map(
      (a): Row => ({
        kind: "assignment",
        refId: a.id,
        courseId: a.courseId,
        title: a.title,
        body: indexText(a.instructions),
        keywords: keywordsOf(a.course.title),
        visibility: "enrolled",
      }),
    );
  },
  async discussion() {
    const posts = await prisma.forumPost.findMany({
      orderBy: { createdAt: "desc" },
      take: 20000,
      select: { id: true, body: true, forum: { select: { title: true, courseId: true } } },
    });
    return posts.map(
      (p): Row => ({
        kind: "discussion",
        refId: p.id,
        courseId: p.forum.courseId,
        title: p.forum.title,
        body: indexText(p.body, 1200),
        keywords: "",
        visibility: "enrolled",
      }),
    );
  },
  async glossary() {
    const rows = await prisma.glossaryTerm.findMany({ take: 10000 });
    return rows.map(
      (g): Row => ({
        kind: "glossary",
        refId: g.id,
        courseId: g.courseId,
        title: g.term,
        body: indexText(g.definition),
        keywords: keywordsOf(...((g.aliases as string[]) ?? [])),
        visibility: g.courseId ? "enrolled" : "public",
      }),
    );
  },
  async library() {
    const rows = await prisma.libraryResource.findMany({
      take: 10000,
      select: { id: true, title: true, author: true, subject: true, type: true },
    });
    return rows.map(
      (r): Row => ({
        kind: "library",
        refId: r.id,
        courseId: null,
        title: r.title,
        body: indexText(`${r.author ?? ""} ${r.subject ?? ""}`),
        keywords: keywordsOf(r.type, r.subject),
        visibility: "public",
      }),
    );
  },
};
export type Kind = keyof typeof collect;
export const INDEX_KINDS = Object.keys(collect) as Kind[];
export async function rebuild(actor: Actor | null, kinds: Kind[] = INDEX_KINDS, mode = "full") {
  if (actor) mustBeRole(actor, ["SUPER_ADMIN", "ICT_ADMIN"]);
  const started = Date.now(),
    per: Record<string, number> = {};
  let removed = 0,
    error: string | null = null;
  try {
    for (const k of kinds) {
      const rows = await collect[k]();
      per[k] = await upsertRows(rows);
      const keep = new Set(rows.map((r) => r.refId));
      const existing = await prisma.searchIndexEntry.findMany({
        where: { kind: k },
        select: { id: true, refId: true },
        take: 100000,
      });
      const gone = existing.filter((e) => !keep.has(e.refId)).map((e) => e.id);
      for (const part of chunk(gone, 500))
        removed += (await prisma.searchIndexEntry.deleteMany({ where: { id: { in: part } } }))
          .count;
    }
  } catch (e) {
    error = (e as Error).message.slice(0, 300);
  }
  const indexed = Object.values(per).reduce((a, b) => a + b, 0),
    run = await prisma.searchIndexRun.create({
      data: { mode, indexed, removed, durationMs: Date.now() - started, error },
    });
  if (actor)
    await audit(actor.id, "SEARCH_INDEX_REBUILT", "SearchIndexRun", run.id, {
      per,
      removed,
      error,
    });
  return { runId: run.id, per, removed, durationMs: run.durationMs, error };
}
export async function stats() {
  const [total, byKind, last] = await Promise.all([
    prisma.searchIndexEntry.count(),
    prisma.searchIndexEntry.groupBy({ by: ["kind"], _count: { _all: true } }),
    prisma.searchIndexRun.findFirst({ orderBy: { startedAt: "desc" } }),
  ]);
  return {
    total,
    byKind: Object.fromEntries(byKind.map((k) => [k.kind, k._count._all])),
    lastRun: last,
  };
}
