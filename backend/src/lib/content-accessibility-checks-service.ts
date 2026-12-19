// A43 CNT046 — content accessibility checks: audits a lesson's HTML (alt text, heading order, table headers, link text, frame titles, captions) and a course-wide summary; reuses the A42 alternatives for media.
import { prisma } from "./prisma.js";
import { auditLessonHtml } from "./a43-cnt-rules.js";
import { mustTeachLesson, isStaffRole, fail, type Actor } from "./a43-kit.js";
export async function checkLesson(actor: Actor, lessonId: string) {
  const l = await mustTeachLesson(actor, lessonId);
  const body = (await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { contentBody: true, contentType: true },
  })) ?? { contentBody: "", contentType: "" };
  const r = auditLessonHtml(body.contentBody ?? "");
  const findings = [...r.findings];
  if (body.contentType === "video") {
    const alts = await prisma.a11yMediaAlternative.findMany({
      where: { lessonId, status: "published" },
      select: { kind: true },
    });
    if (!alts.some((a) => a.kind === "caption"))
      findings.push({
        rule: "video-captions",
        severity: "high",
        detail: "The lesson video has no published captions.",
      });
    if (!alts.some((a) => a.kind === "transcript"))
      findings.push({
        rule: "video-transcript",
        severity: "medium",
        detail: "The lesson video has no published transcript.",
      });
  }
  const w = { high: 12, medium: 6, low: 2 } as const;
  return {
    lessonId,
    title: l.title,
    score: Math.max(0, 100 - findings.reduce((s, f) => s + w[f.severity], 0)),
    passes: findings.every((f) => f.severity === "low"),
    findings,
  };
}
export async function checkCourse(actor: Actor, courseId: string) {
  if (!isStaffRole(actor.role)) fail(403, "For staff.");
  const mods = await prisma.courseModule.findMany({ where: { courseId }, select: { id: true } });
  const ls = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) } },
    select: { id: true, title: true, contentBody: true },
    take: 500,
  });
  const rows = ls.map((l) => {
    const r = auditLessonHtml(l.contentBody ?? "");
    return {
      lessonId: l.id,
      title: l.title,
      score: r.score,
      high: r.findings.filter((f) => f.severity === "high").length,
      total: r.findings.length,
    };
  });
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.score, 0) / rows.length) : 100;
  return {
    courseId,
    lessons: rows.length,
    averageScore: avg,
    failing: rows.filter((r) => r.high > 0).sort((a, b) => a.score - b.score),
  };
}
