// A35 COM015 — feedback availability alerts: when feedback on an assessment is released (by the trainer pressing "release now" or when its release time passes) the learners who sat it are told once, in their language, in-app and by email. releaseFeedbackNow (A34 QUIZ044) calls this; a sweep covers scheduled releases.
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
export async function announceFeedbackAvailable(
  assessmentId: string,
  title: string,
  userIds?: string[],
) {
  const sat = userIds ?? [
    ...new Set(
      (
        await prisma.submission.findMany({
          where: { assessmentId },
          select: { studentUserId: true },
          take: 5000,
        })
      ).map((s) => s.studentUserId),
    ),
  ];
  let told = 0;
  for (const uid of sat) {
    const c = eventNotice("feedback", await langOf(uid), { title });
    const r = await deliver({
      userId: uid,
      title: c.title,
      body: c.body,
      category: "feedback",
      channels: ["in_app", "email"],
      ref: `feedback:${assessmentId}`,
      dedupeWindowMin: 14 * 1440,
    });
    if (r.some((x) => x.status === "sent" || x.status === "deferred")) told++;
  }
  return { notified: told, learners: sat.length };
}
export async function sweepScheduledFeedback(now = new Date()) {
  const rows = await prisma.quizReviewPolicy.findMany({
    where: { releaseAt: { lte: now, gte: new Date(now.getTime() - 2 * 86_400_000) } },
    select: { assessmentId: true },
    take: 300,
  });
  let n = 0;
  for (const r of rows) {
    const a = await prisma.assessment.findUnique({
      where: { id: r.assessmentId },
      select: { title: true },
    });
    if (!a) continue;
    n += (await announceFeedbackAvailable(r.assessmentId, a.title)).notified;
  }
  return { releases: rows.length, notified: n };
}
let timer: NodeJS.Timeout | null = null;
export function startFeedbackReleaseSweep(): boolean {
  if (timer || process.env.FEEDBACK_RELEASE_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepScheduledFeedback().catch((e) => console.error("[feedback-release]", e)),
    15 * 60_000,
  );
  timer.unref?.();
  return true;
}
export function stopFeedbackReleaseSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
