// A46 AI034 — AI-assisted student progress summaries: facts are computed from the records (lessons done, submissions, attendance, scores and their trend); a short note is written from only those facts and rejected if it contains a number that is not in the records, predicts a result, or is too long. The note is queued for the trainer to approve before the student sees it. If AI is unavailable the facts themselves are the note.
import * as K from "./a46-ai-kit.js";
import {
  progressFacts,
  progressPrompt,
  checkNarrative,
  type ProgressFacts,
} from "./a46-ai2-rules.js";

export async function facts(
  actor: K.Actor,
  courseId: string,
  studentId: string,
): Promise<ProgressFacts> {
  await K.mustTeachCourse(actor, courseId);
  const [student, course] = await Promise.all([
    K.prisma.student.findUnique({
      where: { id: studentId },
      select: { fullName: true, userId: true },
    }),
    K.prisma.course.findUnique({ where: { id: courseId }, select: { title: true } }),
  ]);
  if (!student || !course) return K.fail(404, "Student or course not found.");
  const [lessons, done, assessments, subs, att] = await Promise.all([
    K.prisma.lesson.count({ where: { module: { courseId }, isPublished: true } }),
    K.prisma.lessonProgress.count({ where: { studentId, lesson: { module: { courseId } } } }),
    K.prisma.assessment.findMany({
      where: { courseId, isDraft: false },
      select: { id: true, totalMarks: true },
      take: 200,
    }),
    K.prisma.submission.findMany({
      where: { studentUserId: student.userId, assessment: { courseId } },
      select: {
        assessmentId: true,
        score: true,
        submittedAt: true,
        assessment: { select: { totalMarks: true } },
      },
      orderBy: { submittedAt: "asc" },
      take: 200,
    }),
    K.prisma.attendanceRecord
      .findMany({ where: { studentId, courseId }, select: { status: true }, take: 2000 })
      .catch(() => [] as { status: string }[]),
  ]);
  const scored = subs
    .filter((s) => s.score != null && s.assessment?.totalMarks)
    .map((s) => Math.round((s.score! / s.assessment!.totalMarks) * 1000) / 10);
  const present = att.filter((a) => /present|late/i.test(String(a.status))).length;
  const classRows = await K.prisma.submission.findMany({
    where: { assessment: { courseId }, score: { not: null } },
    select: { score: true, assessment: { select: { totalMarks: true } } },
    take: 5000,
  });
  const cls = classRows
    .filter((r) => r.assessment?.totalMarks)
    .map((r) => (r.score! / r.assessment!.totalMarks) * 100);
  return {
    name: student.fullName,
    courseTitle: course.title,
    attendancePct: att.length ? Math.round((present / att.length) * 1000) / 10 : null,
    avgScore: scored.length
      ? Math.round((scored.reduce((s, x) => s + x, 0) / scored.length) * 10) / 10
      : null,
    classAvg: cls.length
      ? Math.round((cls.reduce((s, x) => s + x, 0) / cls.length) * 10) / 10
      : null,
    submitted: new Set(subs.map((s) => s.assessmentId)).size,
    expected: assessments.length,
    lessonsDone: done,
    lessonsTotal: lessons,
    scores: scored,
    atRisk: scored.length >= 2 && scored[scored.length - 1] < 50,
  };
}
export async function summarise(
  actor: K.Actor,
  courseId: string,
  studentId: string,
  i: { useAi?: boolean } = {},
  ask?: K.Ask,
) {
  const f = await facts(actor, courseId, studentId);
  const lines = progressFacts(f);
  let text = lines.join(" ");
  let method: "facts" | "ai" = "facts";
  let disclosure: string | null = null;
  const notes: string[] = [];
  if (i.useAi) {
    try {
      const p = progressPrompt(f, lines);
      const out = await K.callModel({
        actor,
        code: "AI034",
        feature: "trainer-assist",
        courseId,
        system: p.system,
        prompt: p.prompt,
        maxTokens: 500,
        contentType: "progress_summary",
        ask,
        personalised: true,
      });
      const chk = checkNarrative(out.text, lines);
      if (chk.ok) {
        text = out.text.trim();
        method = "ai";
        disclosure = out.disclosure;
      } else notes.push(`The AI note was not used: ${chk.problems.join(" ")}`);
    } catch (e) {
      notes.push(`AI was not available (${(e as Error).message}); the facts are shown instead.`);
    }
  }
  const student = await K.prisma.student.findUnique({
    where: { id: studentId },
    select: { userId: true },
  });
  const ap = await K.submitDraft(actor, {
    kind: "plan",
    code: "AI034",
    contentType: "progress_summary",
    courseId,
    title: `Progress note: ${f.name}`,
    forUserId: student?.userId ?? null,
    draft: { items: lines, text, facts: f, method },
    disclosure,
  });
  return {
    approvalId: ap.id,
    method,
    text,
    facts: lines,
    notes,
    message: "Saved for your approval. The student sees it only after you approve it.",
  };
}
