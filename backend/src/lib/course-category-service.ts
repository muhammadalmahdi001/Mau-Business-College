// A39 ADM007 — course-category administration. Categories form a tree (at most four levels); administrators create, rename, move and retire them and place each course in exactly one category. Moves are checked for loops and depth, and a category with active children or courses cannot be retired.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  MAX_CATEGORY_DEPTH,
  categoryProblem,
  categoryTree,
  categoryWouldCycle,
  depthOf,
} from "./a39-adm-rules.js";
import { mayAct } from "./area-delegation-service.js";
const parents = async () =>
  Object.fromEntries(
    (
      await prisma.courseCategory.findMany({ select: { id: true, parentId: true }, take: 2000 })
    ).map((c) => [c.id, c.parentId]),
  ) as Record<string, string | null>;
const gate = async (actor: { id: string; role: string }) => {
  if (
    !(await mayAct(actor, "categories_manage", [
      "SUPER_ADMIN",
      "ICT_ADMIN",
      "REGISTRAR",
      "PRINCIPAL",
    ]))
  )
    fail(403, "Not allowed.");
};
export async function create(
  actor: { id: string; role: string },
  c: { code: string; name: string; parentId?: string | null; sortOrder?: number },
) {
  await gate(actor);
  const bad = categoryProblem(c);
  if (bad) return fail(400, bad);
  const code = c.code.trim();
  if (await prisma.courseCategory.findUnique({ where: { code } }))
    return fail(409, "That code is already used.");
  if (c.parentId) {
    const p = await parents();
    if (!(c.parentId in p)) return fail(404, "Parent category not found.");
    if (depthOf(p, c.parentId) >= MAX_CATEGORY_DEPTH)
      return fail(400, `Categories go at most ${MAX_CATEGORY_DEPTH} levels deep.`);
  }
  const row = await prisma.courseCategory.create({
    data: {
      code,
      name: c.name.trim(),
      parentId: c.parentId ?? null,
      sortOrder: c.sortOrder ?? 0,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "COURSE_CATEGORY_CREATED", "CourseCategory", row.id, { code });
  return row;
}
export async function rename(actor: { id: string; role: string }, id: string, name: string) {
  await gate(actor);
  if (name.trim().length < 3) return fail(400, "Give the category a name.");
  const r = await prisma.courseCategory.updateMany({ where: { id }, data: { name: name.trim() } });
  if (!r.count) return fail(404, "No such category.");
  await audit(actor.id, "COURSE_CATEGORY_RENAMED", "CourseCategory", id, { name });
  return { id, name: name.trim() };
}
export async function move(
  actor: { id: string; role: string },
  id: string,
  parentId: string | null,
) {
  await gate(actor);
  const p = await parents();
  if (!(id in p)) return fail(404, "No such category.");
  if (parentId && !(parentId in p)) return fail(404, "Parent category not found.");
  if (categoryWouldCycle(p, id, parentId)) return fail(400, "A category cannot sit under itself.");
  const sub = (x: string): number =>
    1 +
    Math.max(
      0,
      ...Object.entries(p)
        .filter(([, par]) => par === x)
        .map(([k]) => sub(k)),
    );
  if (depthOf(p, parentId) + sub(id) > MAX_CATEGORY_DEPTH)
    return fail(400, `That would make the tree more than ${MAX_CATEGORY_DEPTH} levels deep.`);
  await prisma.courseCategory.update({ where: { id }, data: { parentId } });
  await audit(actor.id, "COURSE_CATEGORY_MOVED", "CourseCategory", id, { parentId });
  return { id, parentId };
}
export async function retire(actor: { id: string; role: string }, id: string) {
  await gate(actor);
  const [kids, courses] = await Promise.all([
    prisma.courseCategory.count({ where: { parentId: id, active: true } }),
    prisma.courseCategoryLink.count({ where: { categoryId: id } }),
  ]);
  if (kids) return fail(409, "Retire or move the sub-categories first.");
  if (courses) return fail(409, `${courses} course(s) are in this category. Move them first.`);
  const r = await prisma.courseCategory.updateMany({ where: { id }, data: { active: false } });
  if (!r.count) return fail(404, "No such category.");
  await audit(actor.id, "COURSE_CATEGORY_RETIRED", "CourseCategory", id);
  return { id, active: false };
}
export async function assign(
  actor: { id: string; role: string },
  courseId: string,
  categoryId: string,
) {
  await gate(actor);
  const [c, k] = await Promise.all([
    prisma.course.findUnique({ where: { id: courseId }, select: { id: true } }),
    prisma.courseCategory.findUnique({ where: { id: categoryId } }),
  ]);
  if (!c) return fail(404, "No such course.");
  if (!k || !k.active) return fail(404, "Choose an active category.");
  const row = await prisma.courseCategoryLink.upsert({
    where: { courseId },
    create: { courseId, categoryId, assignedById: actor.id },
    update: { categoryId, assignedById: actor.id, assignedAt: new Date() },
  });
  await audit(actor.id, "COURSE_CATEGORY_ASSIGNED", "Course", courseId, { categoryId });
  return row;
}
export async function tree() {
  const [rows, counts] = await Promise.all([
    prisma.courseCategory.findMany({ where: { active: true }, take: 2000 }),
    prisma.courseCategoryLink.groupBy({ by: ["categoryId"], _count: { _all: true } }),
  ]);
  const n = new Map(counts.map((c) => [c.categoryId, c._count._all]));
  return categoryTree(rows.map((r) => ({ ...r, courses: n.get(r.id) ?? 0 })));
}
export const categoryOf = async (courseId: string) => {
  const l = await prisma.courseCategoryLink.findUnique({ where: { courseId } });
  return l ? prisma.courseCategory.findUnique({ where: { id: l.categoryId } }) : null;
};
