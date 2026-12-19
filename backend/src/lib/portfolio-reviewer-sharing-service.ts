// A41 PORT015 — sharing a portfolio with an authorised reviewer. The learner names a staff member who is allowed to review them and picks items and an expiry (1–30 days); a one-time secret is shown once (only its hash is stored). The reviewer opens the share while signed in as that person; open attempts by anyone else, after expiry or after revocation fail. The learner can see when it was last opened and revoke it.
import { prisma } from "./prisma.js";
import { hashToken, newToken, shareProblem, shareState } from "./a41-port-rules.js";
import { audit, fail, notify, type Actor } from "./a41-kit.js";
import { logAccess, mayReview, studentOfUser } from "./portfolio-kit.js";
export async function create(
  actor: Actor,
  o: { reviewerUserId: string; itemIds?: string[]; expiresInDays: number },
  now = new Date(),
) {
  const st = await studentOfUser(actor.id),
    rev = await prisma.user.findUnique({
      where: { id: o.reviewerUserId },
      select: { id: true, role: true, isActive: true },
    });
  if (!rev || !rev.isActive) return fail(404, "Reviewer not found.");
  const mine = await prisma.portfolioItem.findMany({
    where: { studentId: st.id, ...(o.itemIds?.length ? { id: { in: o.itemIds } } : {}) },
    select: { id: true },
    take: 300,
  });
  if (o.itemIds?.length && mine.length !== new Set(o.itemIds).size)
    return fail(400, "One of the items is not in your portfolio.");
  const staff =
    (await mayReview({ id: rev.id, role: rev.role }, st.id)) || rev.role === "EXAMINATION_OFFICER";
  const bad = shareProblem({
    expiresInDays: o.expiresInDays,
    itemCount: mine.length,
    reviewerIsStaff: staff,
  });
  if (bad) return fail(400, bad);
  const t = newToken(),
    row = await prisma.portfolioShare.create({
      data: {
        studentId: st.id,
        reviewerUserId: rev.id,
        tokenHash: t.hash,
        itemIds: mine.map((m) => m.id),
        expiresAt: new Date(now.getTime() + o.expiresInDays * 86_400_000),
      },
    });
  await notify(
    rev.id,
    "A learner shared a portfolio with you",
    `Open Portfolio Review and enter the share code ${row.id.slice(-6)}… to view ${mine.length} item(s).`,
  );
  await audit(actor.id, "PORTFOLIO_SHARED", "PortfolioShare", row.id, {
    reviewer: rev.id,
    items: mine.length,
  });
  return {
    id: row.id,
    token: t.raw,
    expiresAt: row.expiresAt,
    items: mine.length,
    note: "Copy the code now. It is not shown again.",
  };
}
export async function open(actor: Actor, token: string, now = new Date()) {
  const s = await prisma.portfolioShare.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!s || s.reviewerUserId !== actor.id) return fail(404, "This share was not found for you.");
  const st = shareState(s, now);
  if (st !== "active") return fail(410, `This share is ${st}.`);
  const items = await prisma.portfolioItem.findMany({
    where: { id: { in: s.itemIds as string[] }, studentId: s.studentId },
    orderBy: { addedAt: "desc" },
  });
  const owner = await prisma.student.findUnique({
    where: { id: s.studentId },
    select: { fullName: true },
  });
  await prisma.portfolioShare.update({ where: { id: s.id }, data: { lastViewedAt: now } });
  await logAccess(actor, s.studentId, null, "share", "open");
  return {
    owner: owner?.fullName ?? "Learner",
    expiresAt: s.expiresAt,
    items: items.map((i) => ({
      id: i.id,
      title: i.title,
      description: i.description,
      category: i.category,
      linkUrl: i.linkUrl,
      reviewStatus: i.reviewStatus,
      fileAssetIds: i.fileAssetIds,
    })),
  };
}
export async function mine(actor: Actor, now = new Date()) {
  const st = await studentOfUser(actor.id);
  return (
    await prisma.portfolioShare.findMany({
      where: { studentId: st.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    })
  ).map((s) => ({
    id: s.id,
    reviewerUserId: s.reviewerUserId,
    items: (s.itemIds as string[]).length,
    expiresAt: s.expiresAt,
    state: shareState(s, now),
    lastViewedAt: s.lastViewedAt,
  }));
}
export async function revoke(actor: Actor, id: string) {
  const st = await studentOfUser(actor.id),
    r = await prisma.portfolioShare.updateMany({
      where: { id, studentId: st.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  if (!r.count) return fail(404, "Share not found or already revoked.");
  await audit(actor.id, "PORTFOLIO_SHARE_REVOKED", "PortfolioShare", id, {});
  return { revoked: true };
}
export async function sharedWithMe(actor: Actor, now = new Date()) {
  const rows = await prisma.portfolioShare.findMany({
    where: { reviewerUserId: actor.id, revokedAt: null, expiresAt: { gt: now } },
    orderBy: { expiresAt: "asc" },
    take: 100,
  });
  const names = new Map(
    (
      await prisma.student.findMany({
        where: { id: { in: rows.map((r) => r.studentId) } },
        select: { id: true, fullName: true },
      })
    ).map((s) => [s.id, s.fullName]),
  );
  return rows.map((r) => ({
    id: r.id,
    owner: names.get(r.studentId) ?? "Learner",
    items: (r.itemIds as string[]).length,
    expiresAt: r.expiresAt,
  }));
}
