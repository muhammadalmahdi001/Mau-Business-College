// A9 (STU050) — database side of the learning export.
import { prisma } from "./prisma.js";
import { EXPORT_LIST_LIMIT, shapeLearningExport } from "./student-learning-export.js";

export async function loadLearningExport(userId: string, studentId: string | null) {
  const take = EXPORT_LIST_LIMIT + 1;
  const byDate = { createdAt: "desc" as const };
  const [notebook, lessonNotes, bookmarks, forumPosts, portfolio, lessonProgress, courseFeedback] =
    await Promise.all([
      prisma.notebookEntry.findMany({
        where: { studentUserId: userId },
        orderBy: byDate,
        take,
        select: {
          title: true,
          content: true,
          sourceType: true,
          createdAt: true,
          unit: { select: { code: true, title: true } },
        },
      }),
      prisma.lessonNote.findMany({
        where: { studentUserId: userId },
        orderBy: byDate,
        take,
        select: { body: true, createdAt: true, lessonId: true },
      }),
      prisma.lessonBookmark.findMany({
        where: { studentUserId: userId },
        orderBy: byDate,
        take,
        select: { createdAt: true, lessonId: true },
      }),
      prisma.forumPost.findMany({
        where: { authorId: userId },
        orderBy: byDate,
        take,
        select: { body: true, createdAt: true, forum: { select: { title: true } } },
      }),
      studentId
        ? prisma.portfolioItem.findMany({
            where: { studentId },
            orderBy: { addedAt: "desc" },
            take,
            select: {
              title: true,
              description: true,
              category: true,
              linkUrl: true,
              addedAt: true,
            },
          })
        : [],
      studentId
        ? prisma.lessonProgress.findMany({
            where: { studentId },
            orderBy: { completedAt: "desc" },
            take,
            select: { completedAt: true, lesson: { select: { title: true } } },
          })
        : [],
      studentId
        ? prisma.courseFeedback.findMany({
            where: { studentId },
            orderBy: byDate,
            take,
            select: {
              type: true,
              rating: true,
              comment: true,
              createdAt: true,
              course: { select: { title: true } },
            },
          })
        : [],
    ]);
  const titles = await prisma.lesson.findMany({
    where: {
      id: {
        in: [
          ...new Set([...lessonNotes.map((n) => n.lessonId), ...bookmarks.map((b) => b.lessonId)]),
        ],
      },
    },
    select: { id: true, title: true },
  });
  const t = new Map(titles.map((l) => [l.id, { title: l.title }]));
  return shapeLearningExport({
    notebook,
    portfolio,
    lessonProgress,
    forumPosts,
    courseFeedback,
    lessonNotes: lessonNotes.map((n) => ({ ...n, lesson: t.get(n.lessonId) ?? null })),
    bookmarks: bookmarks.map((b) => ({ ...b, lesson: t.get(b.lessonId) ?? null })),
  });
}
