// A42 SKL002/003/004 — shared lesson delivery: catalogue by track, one lesson with its quiz (answers withheld), completion with a quiz score, and per-track progress.
import { prisma } from "./prisma.js";
import { SKILL_LESSONS, gradeLessonQuiz, lessonByKey, trackProgress } from "./a42-skl-rules.js";
import { fail, mustBeStudent, type Actor } from "./a42-kit.js";
export function lessonsService(track: "digital_literacy" | "research" | "information_evaluation") {
  const mine = async (actor: Actor) =>
    await prisma.skillLessonProgress.findMany({
      where: {
        studentId: (await mustBeStudent(actor)).id,
        lessonKey: { in: SKILL_LESSONS.filter((l) => l.track === track).map((l) => l.key) },
      },
    });
  return {
    catalogue: async (actor: Actor) => {
      const done = await mine(actor);
      return SKILL_LESSONS.filter((l) => l.track === track).map((l) => ({
        key: l.key,
        title: l.title,
        minutes: l.minutes,
        outcomes: l.outcomes,
        status: done.find((d) => d.lessonKey === l.key)?.status ?? "new",
      }));
    },
    open: async (actor: Actor, key: string) => {
      const l = lessonByKey(key);
      if (!l || l.track !== track) return fail(404, "Lesson not found.");
      const st = await mustBeStudent(actor);
      await prisma.skillLessonProgress.upsert({
        where: { studentId_lessonKey: { studentId: st.id, lessonKey: key } },
        create: { studentId: st.id, lessonKey: key },
        update: {},
      });
      return {
        key: l.key,
        title: l.title,
        minutes: l.minutes,
        outcomes: l.outcomes,
        sections: l.sections,
        quiz: l.quiz.map((q) => ({ prompt: q.prompt, options: q.options })),
      };
    },
    complete: async (actor: Actor, key: string, answers: number[]) => {
      const l = lessonByKey(key);
      if (!l || l.track !== track) return fail(404, "Lesson not found.");
      const st = await mustBeStudent(actor);
      const r = gradeLessonQuiz(l, answers ?? []);
      const now = new Date();
      await prisma.skillLessonProgress.upsert({
        where: { studentId_lessonKey: { studentId: st.id, lessonKey: key } },
        create: {
          studentId: st.id,
          lessonKey: key,
          status: r.passed ? "completed" : "started",
          quizScorePct: r.pct,
          completedAt: r.passed ? now : null,
        },
        update: {
          status: r.passed ? "completed" : "started",
          quizScorePct: r.pct,
          completedAt: r.passed ? now : null,
          updatedAt: now,
        },
      });
      return {
        ...r,
        correct: r.passed ? l.quiz.map((q) => q.options[q.answer]) : undefined,
        message: r.passed ? "Lesson complete." : "Review the lesson and try the quiz again.",
      };
    },
    progress: async (actor: Actor) => {
      const done = (await mine(actor))
        .filter((d) => d.status === "completed")
        .map((d) => d.lessonKey);
      return trackProgress(track, done);
    },
  };
}
