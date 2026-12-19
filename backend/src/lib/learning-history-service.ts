// A24 (STU009, ANA041) — reads the student's own lesson completions, hand-ins and achievements into one timeline.
import { prisma } from "./prisma.js";
import { achievementHistory } from "./course-certificate-service.js";
import { buildTimeline, historyCounts, type LearningEvent } from "./learning-history-rules.js";
import type { HistoryKind } from "./learning-history-rules.js";

const SOURCE_CAP = 500; // newest rows per source; a timeline is not an export

export async function learningHistory(
  user: { id: string },
  o: { kind: HistoryKind | null; before: Date | null; limit: number },
) {
  const student = await prisma.student.findUnique({
    where: { userId: user.id },
    select: { id: true },
  });
  if (!student) return null;
  const [lessons, subs, achievements] = await Promise.all([
    prisma.lessonProgress.findMany({
      where: { studentId: student.id },
      orderBy: { completedAt: "desc" },
      take: SOURCE_CAP,
      select: {
        completedAt: true,
        lesson: {
          select: { title: true, module: { select: { course: { select: { title: true } } } } },
        },
      },
    }),
    prisma.submission.findMany({
      where: { studentUserId: user.id, isDraft: false },
      orderBy: { submittedAt: "desc" },
      take: SOURCE_CAP,
      select: {
        submittedAt: true,
        isLate: true,
        assessment: { select: { title: true } },
        assignment: { select: { title: true } },
      },
    }),
    achievementHistory(student.id),
  ]);
  const events: LearningEvent[] = [
    ...lessons.map((l) => ({
      kind: "lesson" as const,
      title: l.lesson.title,
      detail: l.lesson.module.course.title,
      at: l.completedAt,
    })),
    ...subs.map((s) => ({
      kind: (s.assignment ? "assignment" : "assessment") as "assignment" | "assessment",
      title: s.assignment?.title ?? s.assessment?.title ?? "Submission",
      detail: s.isLate ? "Handed in late" : "Handed in",
      at: s.submittedAt,
    })),
    ...achievements.map((a) => ({
      kind: a.kind,
      title: a.title,
      detail: a.kind === "course_certificate" ? null : a.detail,
      at: a.at,
    })), // certificate grade stays off the timeline
  ];
  return { ...buildTimeline(events, o), counts: historyCounts(events) };
}
