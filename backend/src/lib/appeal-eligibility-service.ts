// A40 APL008 — appeal eligibility validation. One place answers "may this learner appeal this result now?" for an examination, an assignment mark or a clarification: ownership, active enrolment status, released and marked, no open appeal, fewer than two earlier appeals, and inside the configurable window. Returns every problem, not just the first, so the learner sees everything at once.
import { prisma } from "./prisma.js";
import { eligibilityProblems } from "./a40-apl-rules.js";
import { stateFor, windowDays } from "./appeal-deadline-service.js";
import { fail } from "./a35-kit.js";
const NOT_ACTIVE = ["SUSPENDED", "WITHDRAWN", "EXCLUDED"];
const student = (userId: string) =>
  prisma.student.findUnique({ where: { userId }, select: { id: true, academicStatus: true } });
export async function forAssessment(userId: string, assessmentId: string, now = new Date()) {
  const [st, a, subs] = await Promise.all([
    student(userId),
    prisma.assessment.findUnique({
      where: { id: assessmentId },
      select: { id: true, resultsPublished: true, resultsPublishedAt: true },
    }),
    prisma.submission.findMany({
      where: { assessmentId, studentUserId: userId },
      select: { score: true, isDraft: true },
    }),
  ]);
  if (!st) return fail(404, "No student record for this account.");
  if (!a) return fail(404, "Assessment not found.");
  const [open, decided, days] = await Promise.all([
    prisma.appeal.count({ where: { studentId: st.id, assessmentId, status: { not: "decided" } } }),
    prisma.appeal.count({ where: { studentId: st.id, assessmentId, status: "decided" } }),
    windowDays(),
  ]);
  const problems = eligibilityProblems({
    kind: "examination",
    ownsRecord: subs.length > 0,
    enrolmentActive: !NOT_ACTIVE.includes(String(st.academicStatus)),
    resultPublished: a.resultsPublished,
    graded: subs.some((s) => s.score !== null),
    publishedAt: a.resultsPublishedAt,
    now,
    windowDays: days,
    openAppeals: open,
    priorDecided: decided,
  });
  return {
    eligible: problems.length === 0,
    problems,
    deadline: await stateFor(a.resultsPublished ? a.resultsPublishedAt : null, now),
  };
}
export async function forAssignment(userId: string, assignmentId: string, now = new Date()) {
  const [st, sub] = await Promise.all([
    student(userId),
    prisma.submission.findFirst({
      where: { assignmentId, studentUserId: userId },
      orderBy: { submittedAt: "desc" },
      select: { isDraft: true, score: true, gradedAt: true },
    }),
  ]);
  if (!st) return fail(404, "No student record for this account.");
  const [open, decided, days] = await Promise.all([
    prisma.appeal.count({ where: { studentId: st.id, assignmentId, status: { not: "decided" } } }),
    prisma.appeal.count({ where: { studentId: st.id, assignmentId, status: "decided" } }),
    windowDays(),
  ]);
  const problems = eligibilityProblems({
    kind: "marking_review",
    ownsRecord: !!sub,
    enrolmentActive: !NOT_ACTIVE.includes(String(st.academicStatus)),
    resultPublished: !!sub && !sub.isDraft && sub.score !== null,
    graded: !!sub && sub.score !== null,
    draft: sub?.isDraft,
    publishedAt: sub?.gradedAt ?? null,
    now,
    windowDays: days,
    openAppeals: open,
    priorDecided: decided,
  });
  return {
    eligible: problems.length === 0,
    problems,
    deadline: await stateFor(sub?.gradedAt ?? null, now),
  };
}
