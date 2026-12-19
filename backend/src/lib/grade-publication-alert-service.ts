// A35 COM016 — grade publication alerts: when results are published (exam-service.publishResults) each candidate is told once, in their language, in-app and by email — only when they can actually see their results; an assignment grade released to one learner uses the same path.
import { prisma } from "./prisma.js";
import { eventNotice } from "./a35-com-rules.js";
import { deliver } from "./delivery-core.js";

async function langOf(uid: string) {
  return (
    (
      await prisma.studentPreference.findFirst({
        where: { studentUserId: uid },
        select: { language: true },
      })
    )?.language ?? "en"
  );
}
export async function announceGrades(assessmentId: string, title: string, userIds: string[]) {
  let told = 0;
  for (const uid of userIds) {
    const c = eventNotice("grade", await langOf(uid), { title });
    const r = await deliver({
      userId: uid,
      title: c.title,
      body: `${c.body} You can ask for a review if you disagree with a mark.`,
      category: "academic",
      channels: ["in_app", "email"],
      ref: `grades:${assessmentId}`,
      dedupeWindowMin: 30 * 1440,
    });
    if (r.some((x) => x.status === "sent" || x.status === "deferred")) told++;
  }
  return told;
}
export async function announceAssignmentGrade(submissionId: string) {
  const s = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { studentUserId: true, assignment: { select: { title: true } }, score: true },
  });
  if (!s?.assignment || s.score === null) return { notified: 0 };
  const c = eventNotice("grade", await langOf(s.studentUserId), { title: s.assignment.title });
  const r = await deliver({
    userId: s.studentUserId,
    title: c.title,
    body: c.body,
    category: "academic",
    channels: ["in_app", "email"],
    ref: `grade:${submissionId}`,
    dedupeWindowMin: 30 * 1440,
  });
  return { notified: r.filter((x) => x.status === "sent" || x.status === "deferred").length };
}
