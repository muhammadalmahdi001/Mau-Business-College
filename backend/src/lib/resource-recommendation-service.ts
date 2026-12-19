// A36 LIB037 — resource recommendations for a learner, rule-based and explainable: required/recommended items on their course lists, resources mapped to outcomes of their units, subject matches with their units, other learners' usefulness ratings and popularity; finished items are left out. Every suggestion carries its reasons.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { recommendationScore } from "./a36-lib-rules.js";
import { applyLibraryPolicies } from "./library-policy-core.js";
import { myCourses } from "./a35-kit.js";
import { usefulnessOf } from "./resource-usefulness-service.js";
export async function recommendFor(user: { id: string; role: string }, limit = 10) {
  const { student, courses } = await myCourses(user.id).catch(() =>
    fail(403, "Recommendations are for enrolled learners."),
  );
  const enr = await prisma.enrollment.findMany({
    where: { studentId: student.id, status: { not: "withdrawn" } },
    select: { unitId: true, unit: { select: { title: true } } },
    take: 50,
  });
  const lists = await prisma.courseReadingList.findMany({
    where: { courseId: { in: courses.map((c) => c.courseId) }, status: "published" },
    select: { id: true },
  });
  const items = await prisma.courseReadingItem.findMany({
    where: { listId: { in: lists.map((l) => l.id) } },
  });
  const outs = await prisma.learningOutcome.findMany({
    where: { unitId: { in: enr.map((e) => e.unitId) } },
    select: { id: true },
  });
  const maps = await prisma.resourceOutcomeMap.findMany({
    where: { outcomeId: { in: outs.map((o) => o.id) } },
  });
  const words = [
    ...new Set(
      enr
        .flatMap((e) => e.unit.title.split(/\s+/))
        .filter((w) => w.length > 3)
        .map((w) => w.toLowerCase()),
    ),
  ];
  const subjectHits = words.length
    ? await prisma.libraryResource.findMany({
        where: {
          OR: words
            .slice(0, 15)
            .map((w) => ({ subject: { contains: w, mode: "insensitive" as const } })),
        },
        select: { id: true },
        take: 100,
      })
    : [];
  const ids = [
    ...new Set([
      ...items.map((i) => i.resourceId),
      ...maps.map((m) => m.resourceId),
      ...subjectHits.map((s) => s.id),
    ]),
  ].slice(0, 120);
  const [res, prog, marks, use] = await Promise.all([
    prisma.libraryResource.findMany({ where: { id: { in: ids } } }),
    prisma.readingProgress.findMany({ where: { userId: user.id, resourceId: { in: ids } } }),
    prisma.libraryBookmark.findMany({
      where: { userId: user.id, resourceId: { in: ids } },
      select: { resourceId: true },
    }),
    prisma.libraryUsageEvent.groupBy({
      by: ["resourceId"],
      where: { resourceId: { in: ids } },
      _count: { _all: true },
    }),
  ]);
  const done = new Set(prog.filter((p) => p.status === "done").map((p) => p.resourceId));
  const marked = new Set(marks.map((m) => m.resourceId));
  const pop = new Map(use.map((u) => [u.resourceId, u._count._all]));
  const scored = [];
  for (const r of res) {
    const it = items
      .filter((i) => i.resourceId === r.id)
      .sort((a, b) => (a.priority === "required" ? -1 : 1))[0];
    const u = await usefulnessOf(r.id).catch(() => null);
    const s = recommendationScore({
      onMyReadingList: !!it,
      priority: it?.priority,
      mapsToMyOutcome: maps.some((m) => m.resourceId === r.id),
      subjectMatches: subjectHits.some((h) => h.id === r.id),
      avgRating: u?.average ?? null,
      ratings: u?.responses ?? 0,
      popularity: pop.get(r.id) ?? 0,
      alreadyDone: done.has(r.id),
      bookmarked: marked.has(r.id),
    });
    if (s.score > 0) scored.push({ resource: r, ...s });
  }
  const top = scored.sort((a, b) => b.score - a.score).slice(0, Math.min(30, limit));
  const shown = await applyLibraryPolicies(
    user,
    top.map((t) => t.resource),
  );
  const ok = new Set(shown.map((s) => s.id));
  return top
    .filter((t) => ok.has(t.resource.id))
    .map((t) => ({
      id: t.resource.id,
      title: t.resource.title,
      type: t.resource.type,
      score: t.score,
      reasons: t.reasons,
    }));
}
