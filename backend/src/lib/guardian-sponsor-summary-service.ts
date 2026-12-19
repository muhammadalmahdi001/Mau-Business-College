// A40 DASH011 — guardian / sponsor learning summary. Built per linked learner and only from the scopes the learner granted (A38 PRV026 `may`): attendance, grades, fees, upcoming deadlines. Never counselling, support tickets or conduct notes.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { forGuardian, may } from "./guardian-access-service.js";
import { guardianSummaryShape } from "./a40-cal-rules.js";
export async function summary(userId: string, now = new Date()) {
  const links = await forGuardian(userId, now);
  if (!links.length) return fail(403, "No learner has linked you as a guardian or sponsor.");
  const learners = [];
  for (const l of links) {
    const scopes = (l.scopes as string[]) ?? [],
      shape = guardianSummaryShape(scopes),
      st = await prisma.student.findUnique({
        where: { userId: l.studentUserId },
        select: { id: true, fullName: true, programme: { select: { name: true } } },
      });
    if (!st) continue;
    const out: Record<string, unknown> = {
      learner: st.fullName,
      programme: st.programme.name,
      relationship: l.relationship,
      shared: Object.entries(shape)
        .filter(([, v]) => v)
        .map(([k]) => k),
    };
    if (shape.attendance && (await may(userId, l.studentUserId, "attendance", now))) {
      const a = await prisma.attendanceRecord.findMany({
        where: {
          studentId: st.id,
          sessionDate: { gte: new Date(now.getTime() - 90 * 86_400_000) },
        },
        select: { present: true },
      });
      out.attendance = {
        sessions: a.length,
        presentPct: a.length
          ? Math.round((a.filter((x) => x.present).length / a.length) * 100)
          : null,
      };
    }
    if (shape.grades && (await may(userId, l.studentUserId, "grades", now))) {
      const g = await prisma.submission.findMany({
        where: { studentUserId: l.studentUserId, gradedAt: { not: null }, score: { not: null } },
        select: { score: true },
        take: 200,
      });
      out.grades = {
        graded: g.length,
        averageScore: g.length
          ? Math.round((g.reduce((n, x) => n + (x.score ?? 0), 0) / g.length) * 10) / 10
          : null,
      };
    }
    if (shape.fees && (await may(userId, l.studentUserId, "fees", now))) {
      const inv = await prisma.invoice.findMany({
        where: { studentId: st.id },
        select: { amountDue: true, amountPaid: true, dueDate: true },
      });
      const bal = inv.reduce((n, i) => n + Number(i.amountDue) - Number(i.amountPaid), 0);
      out.fees = {
        balance: Math.round(bal * 100) / 100,
        overdueInvoices: inv.filter(
          (i) => Number(i.amountDue) > Number(i.amountPaid) && i.dueDate < now,
        ).length,
      };
    }
    if (shape.deadlines && (await may(userId, l.studentUserId, "timetable", now))) {
      const { loadStudentAgenda } = await import("./calendar-agenda-db.js");
      out.nextDeadlines = (await loadStudentAgenda({ id: st.id, userId: l.studentUserId }, 14, now))
        .filter((i) => i.kind === "deadline" && !i.done)
        .slice(0, 5)
        .map((i) => ({ title: i.title, at: i.startsAt }));
    }
    learners.push(out);
  }
  return { generatedAt: now, learners };
}
