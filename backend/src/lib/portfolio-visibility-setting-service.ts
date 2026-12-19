// A41 PORT013 — portfolio visibility settings. Each item is private (default), visible to reviewers, to the course (reviewers and classmates in the same unit) or to the institution. `canView` is the one check every portfolio read uses; `visibleTo` lists the items a viewer may see of another learner's portfolio.
import { prisma } from "./prisma.js";
import { canViewItem, levelProblem, LEVELS } from "./a41-port-rules.js";
import { audit, fail, type Actor } from "./a41-kit.js";
import { itemOf, logAccess, mayReview, ownItem, studentOfUser } from "./portfolio-kit.js";
export const levels = () => LEVELS;
export async function levelOf(itemId: string) {
  return (await prisma.portfolioVisibility.findUnique({ where: { itemId } }))?.level ?? "private";
}
export async function set(actor: Actor, itemId: string, level: string) {
  await ownItem(actor, itemId);
  const bad = levelProblem(level);
  if (bad) return fail(400, bad);
  const prev = await levelOf(itemId);
  await prisma.portfolioVisibility.upsert({
    where: { itemId },
    create: { itemId, level, updatedById: actor.id },
    update: { level, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "PORTFOLIO_VISIBILITY_SET", "PortfolioItem", itemId, {
    from: prev,
    to: level,
  });
  return { itemId, level };
}
export async function setAll(actor: Actor, level: string) {
  const st = await studentOfUser(actor.id),
    bad = levelProblem(level);
  if (bad) return fail(400, bad);
  const ids = (
    await prisma.portfolioItem.findMany({
      where: { studentId: st.id },
      select: { id: true },
      take: 300,
    })
  ).map((i) => i.id);
  for (const itemId of ids)
    await prisma.portfolioVisibility.upsert({
      where: { itemId },
      create: { itemId, level, updatedById: actor.id },
      update: { level, updatedById: actor.id, updatedAt: new Date() },
    });
  await audit(actor.id, "PORTFOLIO_VISIBILITY_SET_ALL", "Student", st.id, {
    level,
    items: ids.length,
  });
  return { items: ids.length, level };
}
export async function mine(actor: Actor) {
  const st = await studentOfUser(actor.id),
    items = await prisma.portfolioItem.findMany({
      where: { studentId: st.id },
      select: { id: true, title: true },
      take: 300,
    }),
    v = new Map(
      (
        await prisma.portfolioVisibility.findMany({
          where: { itemId: { in: items.map((i) => i.id) } },
        })
      ).map((x) => [x.itemId, x.level]),
    );
  return items.map((i) => ({ itemId: i.id, title: i.title, level: v.get(i.id) ?? "private" }));
}
async function classmates(viewerUserId: string, studentId: string) {
  const v = await prisma.student.findUnique({
    where: { userId: viewerUserId },
    select: { id: true },
  });
  if (!v) return false;
  const [a, b] = await Promise.all([
    prisma.enrollment.findMany({
      where: { studentId: v.id, status: { not: "withdrawn" } },
      select: { unitId: true },
      take: 100,
    }),
    prisma.enrollment.findMany({
      where: { studentId, status: { not: "withdrawn" } },
      select: { unitId: true },
      take: 100,
    }),
  ]);
  const s = new Set(a.map((x) => x.unitId));
  return b.some((x) => s.has(x.unitId));
}
export async function canView(actor: Actor, itemId: string, sharedWithMe = false) {
  const it = await itemOf(itemId),
    level = await levelOf(itemId),
    isOwner = it.student.userId === actor.id,
    isReviewer = isOwner ? false : await mayReview(actor, it.studentId),
    isClassmate = isOwner || level !== "course" ? false : await classmates(actor.id, it.studentId);
  return {
    ok: canViewItem({
      level,
      isOwner,
      isReviewer,
      sharedWithMe,
      isClassmate,
      isStaffOversight: ["SUPER_ADMIN", "PROGRAMME_COORDINATOR", "EXAMINATION_OFFICER"].includes(
        actor.role,
      ),
    }),
    level,
    item: it,
  };
}
export async function visibleTo(actor: Actor, studentId: string) {
  const items = await prisma.portfolioItem.findMany({
    where: { studentId },
    orderBy: { addedAt: "desc" },
    take: 300,
  });
  const out = [];
  for (const it of items) {
    const r = await canView(actor, it.id);
    if (r.ok)
      out.push({
        id: it.id,
        title: it.title,
        category: it.category,
        reviewStatus: it.reviewStatus,
        level: r.level,
      });
  }
  if (out.length)
    await logAccess(actor, studentId, null, actor.role === "STUDENT" ? "owner" : "staff", "list");
  return out;
}
