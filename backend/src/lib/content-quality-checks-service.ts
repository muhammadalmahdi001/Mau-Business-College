// A46 AI041 — AI-assisted content quality checks: scores lessons and bank questions (placeholders, missing or duplicate options, answer not among the options, negative wording, mark and difficulty mismatch, thin content, time estimates) and keeps each problem as a finding for the author. A quality score from 0 to 100 is returned per item.
import * as K from "./a46-ai-kit.js";
import { lessonQuality, questionQuality, qualityScore, type Finding } from "./a46-ai2-rules.js";

export async function check(
  actor: K.Actor,
  courseId: string,
  i: { lessonIds?: string[]; questions?: boolean } = {},
) {
  await K.mustTeachCourse(actor, courseId);
  const unitId = await K.kb(courseId);
  const out: { type: string; id: string; title: string; score: number; findings: Finding[] }[] = [];
  const lessons = await K.prisma.lesson.findMany({
    where: { module: { courseId }, ...(i.lessonIds?.length ? { id: { in: i.lessonIds } } : {}) },
    select: { id: true, title: true, contentBody: true, durationMins: true },
    take: 500,
  });
  for (const l of lessons) {
    const f = lessonQuality({
      title: l.title,
      body: l.contentBody ?? "",
      minutes: l.durationMins,
      objectives: /objective|will be able to/i.test(l.contentBody ?? ""),
    });
    out.push({ type: "lesson", id: l.id, title: l.title, score: qualityScore(f), findings: f });
  }
  if (i.questions !== false) {
    const qs = await K.prisma.question.findMany({
      where: { unitId, archivedAt: null },
      select: {
        id: true,
        type: true,
        prompt: true,
        options: true,
        correctAnswer: true,
        marks: true,
        difficulty: true,
      },
      take: 2000,
    });
    for (const q of qs) {
      const f = questionQuality({
        type: q.type,
        prompt: q.prompt,
        options: q.options,
        correct: q.correctAnswer,
        marks: q.marks,
        difficulty: q.difficulty,
      });
      out.push({
        type: "question",
        id: q.id,
        title: q.prompt.slice(0, 80),
        score: qualityScore(f),
        findings: f,
      });
    }
  }
  await K.prisma.a46ContentFinding.updateMany({
    where: { source: "quality", courseId, status: "open" },
    data: { status: "resolved", resolvedById: actor.id },
  });
  const rows = out.flatMap((o) =>
    o.findings.map((f) => ({
      source: "quality",
      courseId,
      targetType: o.type,
      targetRef: o.id,
      rule: f.rule,
      severity: f.severity,
      detail: f.detail,
    })),
  );
  if (rows.length) await K.prisma.a46ContentFinding.createMany({ data: rows.slice(0, 5000) });
  const bad = out.filter((o) => o.findings.length);
  const avg = out.length ? Math.round(out.reduce((s, o) => s + o.score, 0) / out.length) : 100;
  return {
    checked: out.length,
    averageScore: avg,
    withProblems: bad.length,
    worst: bad.sort((a, b) => a.score - b.score).slice(0, 25),
  };
}
export async function open(actor: K.Actor, courseId: string, severity?: string) {
  await K.mustTeachCourse(actor, courseId);
  return K.prisma.a46ContentFinding.findMany({
    where: { source: "quality", courseId, status: "open", ...(severity ? { severity } : {}) },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
}
