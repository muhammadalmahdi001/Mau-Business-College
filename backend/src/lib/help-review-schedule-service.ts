// A39 ONB020 — help-content review scheduling. Each article has an owner and a review interval (default 180 days); schedule() sets both, markReviewed() records that the content was checked and moves the next date forward, board() shows what is overdue, due soon or scheduled, and remindOwners() (run daily) tells owners about articles due within 14 days or overdue, at most once a week each.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { nextReviewFrom, reviewProblem, reviewState } from "./a39-onb-rules.js";
import { HELP_AUTHORS, type Actor } from "./help-article-kit.js";
export async function schedule(
  actor: Actor,
  slug: string,
  o: { ownerId?: string; everyDays?: number },
  now = new Date(),
) {
  if (!HELP_AUTHORS.includes(actor.role)) return fail(403, "Not allowed.");
  const a = await prisma.helpArticle.findUnique({ where: { slug } });
  if (!a) return fail(404, "No such article.");
  const days = o.everyDays ?? a.reviewEveryDays,
    bad = reviewProblem(days);
  if (bad) return fail(400, bad);
  if (
    o.ownerId &&
    !(await prisma.user.findFirst({
      where: { id: o.ownerId, isActive: true },
      select: { id: true },
    }))
  )
    return fail(404, "That owner was not found.");
  const row = await prisma.helpArticle.update({
    where: { slug },
    data: {
      reviewEveryDays: days,
      ownerId: o.ownerId ?? a.ownerId,
      nextReviewAt: nextReviewFrom(a.lastReviewedAt ?? now, days),
    },
  });
  await audit(actor.id, "HELP_REVIEW_SCHEDULED", "HelpArticle", a.id, {
    days,
    ownerId: row.ownerId,
  });
  return { slug, ownerId: row.ownerId, everyDays: days, nextReviewAt: row.nextReviewAt };
}
export async function markReviewed(actor: Actor, slug: string, now = new Date()) {
  if (!HELP_AUTHORS.includes(actor.role)) return fail(403, "Not allowed.");
  const a = await prisma.helpArticle.findUnique({ where: { slug } });
  if (!a) return fail(404, "No such article.");
  if (a.ownerId !== actor.id && !["SUPER_ADMIN", "QA_OFFICER"].includes(actor.role))
    return fail(403, "Only the owner or the quality office can mark this reviewed.");
  const next = nextReviewFrom(now, a.reviewEveryDays);
  await prisma.helpArticle.update({
    where: { slug },
    data: { lastReviewedAt: now, nextReviewAt: next },
  });
  await audit(actor.id, "HELP_REVIEWED", "HelpArticle", a.id);
  return { slug, lastReviewedAt: now, nextReviewAt: next };
}
export async function board(actor: Actor, now = new Date()) {
  if (!HELP_AUTHORS.includes(actor.role) && actor.role !== "AUDITOR")
    return fail(403, "Not allowed.");
  return (
    await prisma.helpArticle.findMany({
      where: { status: "published" },
      orderBy: { nextReviewAt: "asc" },
      take: 300,
    })
  ).map((a) => ({
    slug: a.slug,
    title: a.title,
    kind: a.kind,
    ownerId: a.ownerId,
    lastReviewedAt: a.lastReviewedAt,
    nextReviewAt: a.nextReviewAt,
    ...reviewState(a.nextReviewAt, now),
  }));
}
export async function remindOwners(now = new Date()) {
  const rows = await prisma.helpArticle.findMany({
    where: {
      status: "published",
      nextReviewAt: { lte: new Date(now.getTime() + 14 * 86_400_000) },
    },
    take: 300,
  });
  let sent = 0;
  for (const a of rows) {
    if (a.ownerId === "system") continue;
    const st = reviewState(a.nextReviewAt, now);
    await notify(
      a.ownerId,
      "Help article review due",
      st.state === "overdue"
        ? `"${a.title}" is ${st.days} day(s) overdue for review.`
        : `"${a.title}" is due for review in ${st.days} day(s).`,
    );
    sent++;
  }
  return { due: rows.length, notified: sent };
}
