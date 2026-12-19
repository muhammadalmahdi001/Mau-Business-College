// A32 GRD034/035/036/037 — loads the missing-work treatments, reassessment results and misconduct links the gradebook must apply, keyed "assessmentId|studentUserId".
import { prisma } from "./prisma.js";
import type { Adjustment } from "./grade-ops-rules.js";

export async function loadAdjustments(
  assessmentIds: string[],
  studentUserIds: string[],
): Promise<Map<string, Adjustment>> {
  const out = new Map<string, Adjustment>();
  if (assessmentIds.length === 0 || studentUserIds.length === 0) return out;
  try {
    const [missing, reass, subs] = await Promise.all([
      prisma.missingAssessmentRecord.findMany({
        where: { assessmentId: { in: assessmentIds }, studentUserId: { in: studentUserIds } },
        select: { assessmentId: true, studentUserId: true, treatment: true },
      }),
      prisma.reassessmentResult.findMany({
        where: { assessmentId: { in: assessmentIds }, studentUserId: { in: studentUserIds } },
        orderBy: { createdAt: "asc" },
        select: { assessmentId: true, studentUserId: true, finalScore: true },
      }),
      prisma.submission.findMany({
        where: { assessmentId: { in: assessmentIds }, studentUserId: { in: studentUserIds } },
        select: { id: true, assessmentId: true, studentUserId: true },
      }),
    ]);
    const key = (a: string | null, u: string) => `${a}|${u}`;
    const get = (k: string) => out.get(k) ?? {};
    for (const m of missing)
      out.set(key(m.assessmentId, m.studentUserId), {
        ...get(key(m.assessmentId, m.studentUserId)),
        treatment: m.treatment,
      });
    for (const r of reass)
      out.set(key(r.assessmentId, r.studentUserId), {
        ...get(key(r.assessmentId, r.studentUserId)),
        reassessmentFinal: r.finalScore,
      });
    if (subs.length) {
      const links = await prisma.gradeIntegrityLink.findMany({
        where: { submissionId: { in: subs.map((s) => s.id) }, status: "active" },
        select: { submissionId: true, status: true, effect: true, capPercent: true },
      });
      const by = new Map(subs.map((s) => [s.id, s]));
      for (const l of links) {
        const s = by.get(l.submissionId);
        if (s)
          out.set(key(s.assessmentId, s.studentUserId), {
            ...get(key(s.assessmentId, s.studentUserId)),
            link: { status: l.status, effect: l.effect, capPercent: l.capPercent },
          });
      }
    }
  } catch (err) {
    console.error("Gradebook adjustments failed to load; showing unadjusted marks", err);
  }
  return out;
}
