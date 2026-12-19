// A42 PATH014 — alternative resource recommendations. When a learner struggles with a unit after using one kind of material, this suggests the same unit's lessons in a different format (video, reading, interactive, audio) they have not used, ranked by their preference and what has not worked.
import { prisma } from "./prisma.js";
import { alternativeResources, type ResourceFact } from "./a42-path-rules.js";
import { lessonsForUnit, unitPerformance } from "./a42-path-reco.js";
import { mustBeStudent, type Actor } from "./a42-kit.js";
const FORMAT: Record<string, ResourceFact["format"]> = {
  video: "video",
  reading: "reading",
  interactive: "interactive",
  audio: "audio",
  quiz: "practice",
  scorm: "interactive",
};
export async function forUnit(actor: Actor, unitId: string) {
  const st = await mustBeStudent(actor);
  const [lessons, done, perf, prof] = await Promise.all([
    lessonsForUnit(unitId),
    prisma.lessonProgress.findMany({
      where: { studentId: st.id, lesson: { module: { course: { unitId } } } },
      select: { lessonId: true },
    }),
    unitPerformance(st.userId, [unitId]),
    prisma.accessibilityProfile.findUnique({
      where: { userId: actor.id },
      select: { captions: true, transcript: true },
    }),
  ]);
  const pct = perf[0]?.avgPct ?? null;
  const res: ResourceFact[] = lessons.map((l) => ({
    ref: l.id,
    title: l.title,
    format: FORMAT[l.contentType] ?? "reading",
    unitId,
  }));
  const tried = done.map((d) => ({
    ref: d.lessonId,
    format: res.find((r) => r.ref === d.lessonId)?.format ?? "reading",
    scorePct: pct ?? 100,
  }));
  const prefers = prof?.transcript ? "reading" : prof?.captions ? "video" : null;
  return {
    unitId,
    unitAvgPct: pct,
    struggling: pct != null && pct < 50,
    suggestions:
      pct != null && pct < 60 ? alternativeResources(res, tried, unitId, prefers).slice(0, 5) : [],
    note:
      pct == null || pct >= 60
        ? "No alternative material is suggested while your results are on track."
        : undefined,
  };
}
