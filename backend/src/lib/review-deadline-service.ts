// A34 QA021 — review deadlines: set or extend a due date (with a reason), a sweep that reminds reviewers and escalates long-overdue reviews to whoever assigned them, and an overdue overview. Runs every hour.
import { prisma } from "./prisma.js";
import { deadlineSummary, dueProblem, escalationDue, isOpen, reminderDue } from "./a34-qa-rules.js";
import { audit, fail, notify } from "./a34-kit.js";
import { kindLabel, loadSubject, reviewOf } from "./qa-review-core.js";

type Actor = { id: string; role: string };
const MANAGERS = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
];
export async function setDueDate(reviewId: string, dueAt: Date, reason: string, actor: Actor) {
  if (!MANAGERS.includes(actor.role)) fail(403, "You can't change review deadlines.");
  const r = await reviewOf(reviewId);
  if (!isOpen(r.status)) fail(409, "Only an open review has a deadline.");
  const bad = dueProblem(dueAt, new Date());
  if (bad) fail(400, bad);
  if (r.dueAt && dueAt > r.dueAt && reason.trim().length < 5)
    fail(400, "Say why the deadline is being extended.");
  const row = await prisma.qaReview.update({
    where: { id: r.id },
    data: { dueAt, remindedAt: null, escalatedAt: null },
  });
  await notify(
    r.reviewerId,
    "Review deadline changed",
    `${kindLabel(r.kind)} now due ${dueAt.toISOString().slice(0, 10)}.${reason.trim() ? " " + reason.trim() : ""}`,
  );
  await audit(actor.id, "QA_REVIEW_DUE_CHANGED", "QaReview", r.id, {
    from: r.dueAt,
    to: dueAt,
    reason,
  });
  return row;
}
export async function sweepDeadlines(now = new Date()) {
  const open = await prisma.qaReview.findMany({
    where: { status: "assigned", dueAt: { not: null } },
    take: 2000,
  });
  let reminded = 0,
    escalated = 0;
  for (const r of open) {
    if (escalationDue(r, now)) {
      const t = await loadSubject(r.subjectType, r.subjectId)
        .then((s) => s.title)
        .catch(() => r.subjectId);
      await notify(
        r.assignedById,
        `Review overdue: ${kindLabel(r.kind)}`,
        `${t} is more than 3 days late.`,
      );
      await prisma.qaReview.update({ where: { id: r.id }, data: { escalatedAt: now } });
      escalated++;
    }
    if (reminderDue(r, now)) {
      const t = await loadSubject(r.subjectType, r.subjectId)
        .then((s) => s.title)
        .catch(() => r.subjectId);
      await notify(
        r.reviewerId,
        r.dueAt! < now ? `Overdue: ${kindLabel(r.kind)}` : `Due soon: ${kindLabel(r.kind)}`,
        t,
      );
      await prisma.qaReview.update({ where: { id: r.id }, data: { remindedAt: now } });
      reminded++;
    }
  }
  return { examined: open.length, reminded, escalated };
}
export async function deadlineOverview(now = new Date()) {
  return deadlineSummary(
    await prisma.qaReview.findMany({
      where: { status: "assigned" },
      select: { status: true, dueAt: true, remindedAt: true, escalatedAt: true, reviewerId: true },
      take: 5000,
    }),
    now,
  );
}
export async function overdueReviews(now = new Date()) {
  return prisma.qaReview.findMany({
    where: { status: "assigned", dueAt: { lt: now } },
    orderBy: { dueAt: "asc" },
    take: 200,
  });
}
let timer: NodeJS.Timeout | null = null;
export function startReviewDeadlineSweep(): boolean {
  if (timer || process.env.QA_REVIEW_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void sweepDeadlines().catch((e) => console.error("[qa-review-sweep]", e)),
    3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopReviewDeadlineSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
