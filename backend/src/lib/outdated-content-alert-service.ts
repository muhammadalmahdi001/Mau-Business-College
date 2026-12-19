// A35 FDB022 — outdated-content alerts: every day, trainers get one notice listing their lessons that are past review date; each lesson is alerted once per review date (so extending the date re-arms it) and a quality officer gets the institution total.
import { prisma } from "./prisma.js";
import { alertText, alertsToSend } from "./a35-fdb-rules.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";

export async function sweepOutdatedContent(now = new Date()) {
  const lessons = await prisma.lesson.findMany({
    where: { isPublished: true, reviewDueDate: { lt: now } },
    select: {
      id: true,
      title: true,
      reviewDueDate: true,
      module: {
        select: { course: { select: { trainerId: true, trainer: { select: { userId: true } } } } },
      },
    },
    take: 5000,
  });
  if (!lessons.length) return { overdue: 0, alerted: 0, trainersNotified: 0 };
  const done = await prisma.contentReviewAlert.findMany({
    where: { lessonId: { in: lessons.map((l) => l.id) } },
    select: { lessonId: true, reviewDueDate: true },
  });
  const alerted = new Set(done.map((d) => `${d.lessonId}:${d.reviewDueDate.toISOString()}`));
  const fresh = alertsToSend(
    lessons.map((l) => ({
      lessonId: l.id,
      title: l.title,
      reviewDueDate: l.reviewDueDate!,
      userId: l.module?.course?.trainer?.userId ?? null,
    })),
    alerted,
    now,
  );
  const byTrainer = new Map<string, string[]>();
  const orphan: string[] = [];
  for (const f of fresh) {
    if (f.userId) byTrainer.set(f.userId, [...(byTrainer.get(f.userId) ?? []), f.title]);
    else orphan.push(f.title);
  }
  for (const [uid, titles] of byTrainer) {
    const t = alertText(titles);
    await notify(uid, t.title, t.body);
  }
  if (fresh.length) {
    const qa = await activeUsersWithRole("QA_OFFICER", 5);
    const t = alertText([...orphan, ...[...byTrainer.values()].flat()]);
    for (const q of qa)
      await notify(
        q,
        `${t.title} (institution)`,
        orphan.length ? `${orphan.length} have no trainer assigned. ${t.body}` : t.body,
      );
  }
  for (const f of fresh)
    await prisma.contentReviewAlert
      .create({
        data: { lessonId: f.lessonId, reviewDueDate: f.reviewDueDate, alertedUserId: f.userId },
      })
      .catch(() => undefined);
  if (fresh.length)
    await audit(null, "OUTDATED_CONTENT_ALERTED", "Lesson", "batch", { lessons: fresh.length });
  return { overdue: lessons.length, alerted: fresh.length, trainersNotified: byTrainer.size };
}
export async function alertHistory(lessonId: string, actor: { id: string; role: string }) {
  if (
    !["QA_OFFICER", "DEPARTMENT_HEAD", "SUPER_ADMIN", "PRINCIPAL", "TRAINER"].includes(actor.role)
  )
    fail(403, "You can't see content alerts.");
  return prisma.contentReviewAlert.findMany({
    where: { lessonId },
    orderBy: { alertedAt: "desc" },
    take: 20,
  });
}
let timer: NodeJS.Timeout | null = null;
export function startOutdatedContentSweep(): boolean {
  if (timer || process.env.OUTDATED_CONTENT_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepOutdatedContent().catch((e) => console.error("[outdated-content]", e)),
    24 * 3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopOutdatedContentSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
