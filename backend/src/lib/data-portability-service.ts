// A35 DATA030 — data portability controls: a learner can download their own data (profile, enrolments, results, attendance, submissions, feedback, notifications) as one JSON file, choosing the sections. It is built on the spot and never stored; one request per 24 hours; each request is logged (not its content). Staff have no way to build this for someone else here.
import { prisma } from "./prisma.js";
import {
  portabilityCooldownProblem,
  sectionsProblem,
  PORTABILITY_SECTIONS,
} from "./a35-dex-rules.js";
import { audit, fail, studentOf } from "./a35-kit.js";

export const sectionList = () => [...PORTABILITY_SECTIONS];
export async function myDataPackage(userId: string, sections: string[]) {
  const bad = sectionsProblem(sections);
  if (bad) fail(400, bad);
  const st = await studentOf(userId);
  const last = await prisma.exportJob.findFirst({
    where: { requestedById: userId, kind: "portability" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  const cool = portabilityCooldownProblem(last?.createdAt ?? null, new Date());
  if (cool) fail(429, cool);
  const out: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    format: "measur-portability-1",
  };
  const want = new Set(sections);
  if (want.has("profile")) {
    const s = await prisma.student.findUnique({
      where: { id: st.id },
      select: {
        fullName: true,
        studentNumber: true,
        admissionNumber: true,
        intake: true,
        studyMode: true,
        academicStatus: true,
        programme: { select: { name: true } },
        user: { select: { email: true, phone: true, createdAt: true } },
      },
    });
    out.profile = s && { ...s, programme: s.programme.name };
  }
  if (want.has("enrolments"))
    out.enrolments = (
      await prisma.enrollment.findMany({
        where: { studentId: st.id },
        select: {
          semester: true,
          status: true,
          finalGrade: true,
          unit: { select: { code: true, title: true } },
        },
        take: 500,
      })
    ).map((e) => ({
      semester: e.semester,
      status: e.status,
      finalGrade: e.finalGrade,
      unit: `${e.unit.code} ${e.unit.title}`,
    }));
  if (want.has("results"))
    out.results = (
      await prisma.submission.findMany({
        where: {
          studentUserId: userId,
          assessmentId: { not: null },
          assessment: { resultsPublished: true },
        },
        select: {
          score: true,
          submittedAt: true,
          assessment: { select: { title: true, totalMarks: true } },
        },
        take: 1000,
      })
    ).map((s) => ({
      assessment: s.assessment?.title,
      score: s.score,
      outOf: s.assessment?.totalMarks,
      at: s.submittedAt,
    }));
  if (want.has("attendance"))
    out.attendance = (
      await prisma.attendanceRecord.findMany({
        where: { studentId: st.id },
        select: {
          sessionDate: true,
          status: true,
          minutesLate: true,
          course: { select: { title: true } },
        },
        orderBy: { sessionDate: "desc" },
        take: 3000,
      })
    ).map((a) => ({
      date: a.sessionDate,
      course: a.course.title,
      status: a.status,
      minutesLate: a.minutesLate,
    }));
  if (want.has("submissions"))
    out.submissions = (
      await prisma.submission.findMany({
        where: { studentUserId: userId, assignmentId: { not: null } },
        select: {
          submittedAt: true,
          score: true,
          feedback: true,
          textAnswer: true,
          assignment: { select: { title: true } },
        },
        take: 1000,
      })
    ).map((s) => ({
      assignment: s.assignment?.title,
      submittedAt: s.submittedAt,
      score: s.score,
      feedback: s.feedback,
      answer: s.textAnswer,
    }));
  if (want.has("feedback"))
    out.feedback = await prisma.courseFeedback.findMany({
      where: { studentId: st.id },
      select: { type: true, rating: true, comment: true, createdAt: true },
      take: 500,
    });
  if (want.has("notifications"))
    out.notifications = await prisma.notification.findMany({
      where: { userId },
      select: { title: true, body: true, channel: true, sentAt: true },
      orderBy: { sentAt: "desc" },
      take: 500,
    });
  await prisma.exportJob.create({
    data: {
      kind: "portability",
      params: { sections } as object,
      status: "ready",
      requestedById: userId,
      requestedByRole: "STUDENT",
      rowCount: sections.length,
      expiresAt: new Date(),
      purgedAt: new Date(),
    },
  });
  await audit(userId, "DATA_PORTABILITY_EXPORT", "Student", st.id, { sections });
  return { filename: `my-data-${new Date().toISOString().slice(0, 10)}.json`, data: out };
}
export async function lastRequest(userId: string) {
  const j = await prisma.exportJob.findFirst({
    where: { requestedById: userId, kind: "portability" },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true },
  });
  return {
    lastAt: j?.createdAt ?? null,
    nextAllowedAt: j ? new Date(j.createdAt.getTime() + 86_400_000) : null,
  };
}
