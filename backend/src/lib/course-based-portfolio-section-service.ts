// A41 PORT002 — course-based portfolio sections. A learner organises portfolio items into named sections inside each course they are enrolled in; an item can sit in one section per course; sections are ordered and can be removed (items stay in the portfolio).
import { prisma } from "./prisma.js";
import { sectionProblem } from "./a41-port-rules.js";
import { audit, fail, scopeOf, type Actor } from "./a41-kit.js";
import { ownItem, studentOfUser } from "./portfolio-kit.js";
export async function create(actor: Actor, courseId: string, title: string) {
  const st = await studentOfUser(actor.id),
    scope = await scopeOf(actor);
  if (!scope.courseIds.includes(courseId)) return fail(403, "You are not enrolled in that course.");
  const n = await prisma.portfolioSection.count({ where: { studentId: st.id, courseId } }),
    bad = sectionProblem(title, n);
  if (bad) return fail(400, bad);
  const dup = await prisma.portfolioSection.findUnique({
    where: { studentId_courseId_title: { studentId: st.id, courseId, title: title.trim() } },
  });
  if (dup) return fail(409, "You already have a section with that title in this course.");
  const row = await prisma.portfolioSection.create({
    data: { studentId: st.id, courseId, title: title.trim(), sortOrder: n },
  });
  await audit(actor.id, "PORTFOLIO_SECTION_CREATED", "PortfolioSection", row.id, { courseId });
  return row;
}
export async function place(actor: Actor, sectionId: string, itemId: string) {
  const st = await studentOfUser(actor.id),
    sec = await prisma.portfolioSection.findUnique({ where: { id: sectionId } });
  if (!sec || sec.studentId !== st.id) return fail(404, "Section not found.");
  await ownItem(actor, itemId);
  const sibling = await prisma.portfolioSection.findMany({
    where: { studentId: st.id, courseId: sec.courseId },
    select: { id: true },
  });
  const moved = await prisma.portfolioSectionItem.deleteMany({
    where: { itemId, sectionId: { in: sibling.map((s) => s.id), not: sectionId } },
  });
  const n = await prisma.portfolioSectionItem.count({ where: { sectionId } });
  const row = await prisma.portfolioSectionItem.upsert({
    where: { sectionId_itemId: { sectionId, itemId } },
    create: { sectionId, itemId, sortOrder: n },
    update: {},
  });
  return { ...row, movedFromOtherSection: moved.count > 0 };
}
export async function unplace(actor: Actor, sectionId: string, itemId: string) {
  const st = await studentOfUser(actor.id),
    sec = await prisma.portfolioSection.findUnique({ where: { id: sectionId } });
  if (!sec || sec.studentId !== st.id) return fail(404, "Section not found.");
  const r = await prisma.portfolioSectionItem.deleteMany({ where: { sectionId, itemId } });
  return { removed: r.count > 0 };
}
export async function remove(actor: Actor, sectionId: string) {
  const st = await studentOfUser(actor.id),
    sec = await prisma.portfolioSection.findUnique({ where: { id: sectionId } });
  if (!sec || sec.studentId !== st.id) return fail(404, "Section not found.");
  await prisma.portfolioSectionItem.deleteMany({ where: { sectionId } });
  await prisma.portfolioSection.delete({ where: { id: sectionId } });
  return { removed: true };
}
export async function mine(actor: Actor, courseId?: string) {
  const st = await studentOfUser(actor.id),
    secs = await prisma.portfolioSection.findMany({
      where: { studentId: st.id, ...(courseId ? { courseId } : {}) },
      orderBy: [{ courseId: "asc" }, { sortOrder: "asc" }],
      take: 200,
    });
  const links = await prisma.portfolioSectionItem.findMany({
    where: { sectionId: { in: secs.map((s) => s.id) } },
    orderBy: { sortOrder: "asc" },
    take: 2000,
  });
  const items = new Map(
    (
      await prisma.portfolioItem.findMany({
        where: { id: { in: links.map((l) => l.itemId) } },
        select: { id: true, title: true, category: true, reviewStatus: true },
      })
    ).map((i) => [i.id, i]),
  );
  const courses = new Map(
    (
      await prisma.course.findMany({
        where: { id: { in: [...new Set(secs.map((s) => s.courseId))] } },
        select: { id: true, title: true },
      })
    ).map((c) => [c.id, c.title]),
  );
  return secs.map((s) => ({
    id: s.id,
    courseId: s.courseId,
    course: courses.get(s.courseId) ?? "",
    title: s.title,
    items: links
      .filter((l) => l.sectionId === s.id)
      .map((l) => items.get(l.itemId))
      .filter(Boolean),
  }));
}
