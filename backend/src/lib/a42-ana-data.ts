// A42 ANA — builds the five prediction features for learners in bulk from attendance, graded work, lesson progress and activity. Labelled learners are those who graduated (completed) or withdrew/were excluded (did not); everyone else is scored. Because past snapshots are not stored, "daysSinceActivity" is the longest inactivity gap in the learner's record for labelled learners and max(longest gap, current gap) for active ones.
import { prisma } from "./prisma.js";
import type { Labelled, Row } from "./a42-ana-rules.js";
export type Learner = {
  id: string;
  userId: string;
  programmeId: string;
  intake: string;
  studyMode: string;
  status: string;
};
const DAY = 86_400_000;
export async function loadLearners(
  where: Record<string, unknown> = {},
  take = 5000,
): Promise<Learner[]> {
  return (
    await prisma.student.findMany({
      where,
      select: {
        id: true,
        userId: true,
        programmeId: true,
        intake: true,
        studyMode: true,
        academicStatus: true,
      },
      take,
    })
  ).map((s) => ({
    id: s.id,
    userId: s.userId,
    programmeId: s.programmeId,
    intake: s.intake,
    studyMode: s.studyMode,
    status: s.academicStatus,
  }));
}
export async function featureRows(
  learners: Learner[],
  now = new Date(),
): Promise<Map<string, Row>> {
  const ids = learners.map((l) => l.id),
    uids = learners.map((l) => l.userId);
  const out = new Map<string, Row>();
  if (!ids.length) return out;
  const [att, subs, enr, prog] = await Promise.all([
    prisma.attendanceRecord.findMany({
      where: { studentId: { in: ids }, status: { not: "EXCUSED" } },
      select: { studentId: true, present: true },
      take: 400_000,
    }),
    prisma.submission.findMany({
      where: { studentUserId: { in: uids }, isDraft: false },
      select: {
        studentUserId: true,
        score: true,
        submittedAt: true,
        assignment: { select: { dueAt: true, totalMarks: true } },
        assessment: { select: { totalMarks: true } },
      },
      take: 300_000,
    }),
    prisma.enrollment.findMany({
      where: { studentId: { in: ids } },
      select: { studentId: true, unitId: true },
      take: 300_000,
    }),
    prisma.lessonProgress.findMany({
      where: { studentId: { in: ids } },
      select: { studentId: true, completedAt: true },
      orderBy: { completedAt: "asc" },
      take: 600_000,
    }),
  ]);
  const unitIds = [...new Set(enr.map((e) => e.unitId))];
  const lessons = unitIds.length
    ? await prisma.lesson.findMany({
        where: { isPublished: true, module: { course: { unitId: { in: unitIds } } } },
        select: { module: { select: { course: { select: { unitId: true } } } } },
        take: 200_000,
      })
    : [];
  const perUnit = new Map<string, number>();
  for (const l of lessons) {
    const u = l.module.course.unitId;
    perUnit.set(u, (perUnit.get(u) ?? 0) + 1);
  }
  const g = <T>(m: Map<string, T[]>, k: string) => m.get(k) ?? [];
  const push = <T>(m: Map<string, T[]>, k: string, v: T) => {
    const a = m.get(k);
    if (a) a.push(v);
    else m.set(k, [v]);
  };
  const aM = new Map<string, boolean[]>();
  for (const a of att) push(aM, a.studentId, a.present);
  const sM = new Map<string, typeof subs>();
  for (const s of subs) push(sM, s.studentUserId, s);
  const eM = new Map<string, string[]>();
  for (const e of enr) push(eM, e.studentId, e.unitId);
  const pM = new Map<string, Date[]>();
  for (const p of prog) push(pM, p.studentId, p.completedAt);
  for (const l of learners) {
    const a = g(aM, l.id),
      s = g(sM, l.userId),
      units = [...new Set(g(eM, l.id))],
      p = g(pM, l.id);
    const total = units.reduce((n, u) => n + (perUnit.get(u) ?? 0), 0);
    const marks = s
      .filter((x) => x.score != null)
      .map((x) => {
        const t = x.assessment?.totalMarks ?? x.assignment?.totalMarks;
        return t ? Math.max(0, Math.min(100, ((x.score as number) / t) * 100)) : null;
      })
      .filter((x): x is number => x != null);
    const dueSubs = s.filter((x) => x.assignment?.dueAt && x.submittedAt);
    let gap = 0;
    for (let i = 1; i < p.length; i++)
      gap = Math.max(gap, (p[i].getTime() - p[i - 1].getTime()) / DAY);
    if (["ACTIVE", "ON_LEAVE", "SUSPENDED"].includes(l.status) && p.length)
      gap = Math.max(gap, (now.getTime() - p[p.length - 1].getTime()) / DAY);
    out.set(l.id, {
      attendancePct: a.length ? (a.filter(Boolean).length / a.length) * 100 : 0,
      avgMarkPct: marks.length ? marks.reduce((x, y) => x + y, 0) / marks.length : 0,
      lessonCompletionPct: total ? Math.min(100, (p.length / total) * 100) : 0,
      onTimeSubmissionPct: dueSubs.length
        ? (dueSubs.filter((x) => x.submittedAt! <= x.assignment!.dueAt).length / dueSubs.length) *
          100
        : 0,
      daysSinceActivity: Math.round(gap),
    });
  }
  return out;
}
export const labelOf = (status: string): 0 | 1 | null =>
  status === "GRADUATED" ? 1 : status === "WITHDRAWN" || status === "EXCLUDED" ? 0 : null;
export async function labelledRows(
  now = new Date(),
): Promise<{ rows: Labelled[]; learners: Learner[] }> {
  const learners = await loadLearners({
    academicStatus: { in: ["GRADUATED", "WITHDRAWN", "EXCLUDED"] },
  });
  const f = await featureRows(learners, now);
  const rows: Labelled[] = [];
  for (const l of learners) {
    const x = f.get(l.id),
      y = labelOf(l.status);
    if (x && y != null && (x.attendancePct > 0 || x.lessonCompletionPct > 0 || x.avgMarkPct > 0))
      rows.push({
        id: l.id,
        x,
        y,
        groups: { programme: l.programmeId, intake: l.intake, studyMode: l.studyMode },
      });
  }
  return { rows: rows.sort((a, b) => a.id.localeCompare(b.id)), learners };
}
export const ANA_ROLES = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
  "REGISTRAR",
  "DEPARTMENT_HEAD",
] as const;
