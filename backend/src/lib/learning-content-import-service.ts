// A37 DATA007 — learning-content import: lessons per course module. Modules are created when missing; every imported lesson arrives unpublished and
// "pending_review" so a trainer or coordinator approves it before learners see it.
import { prisma } from "./prisma.js";
import {
  type Actor,
  type CommitResult,
  type Importer,
  type Line,
  type Row,
  bad,
  emptyResult,
  lc,
  uniq,
} from "./import-kit-37.js";
async function coursesFor(rows: Row[]) {
  const units = await prisma.unit.findMany({
    where: { code: { in: uniq(rows.map((r) => r.unitCode)) } },
    select: { id: true, code: true },
  });
  const courses = await prisma.course.findMany({
    where: { unitId: { in: units.map((u) => u.id) } },
    select: { id: true, unitId: true, title: true },
  });
  const code = new Map(units.map((u) => [u.id, lc(u.code)]));
  return new Map(courses.map((c) => [`${code.get(c.unitId)}|${lc(c.title)}`, c.id]));
}
export async function existing(rows: Row[]) {
  const out = new Map<number, string>();
  const cmap = await coursesFor(rows);
  const mods = await prisma.courseModule.findMany({
    where: { courseId: { in: [...cmap.values()] } },
    select: { id: true, courseId: true, title: true, lessons: { select: { title: true } } },
  });
  const have = new Set(
    mods.flatMap((m) => m.lessons.map((l) => `${m.courseId}|${lc(m.title)}|${lc(l.title)}`)),
  );
  rows.forEach((r, i) => {
    const cid = cmap.get(`${lc(r.unitCode)}|${lc(r.courseTitle)}`);
    if (cid && have.has(`${cid}|${lc(r.moduleTitle)}|${lc(r.lessonTitle)}`))
      out.set(i + 2, "This lesson already exists in the module");
  });
  return out;
}
export async function commit(actor: Actor, rows: Line[]): Promise<CommitResult> {
  const res = emptyResult();
  const cmap = await coursesFor(rows.map((x) => x.r));
  for (const { line, r } of rows) {
    try {
      const courseId = cmap.get(`${lc(r.unitCode)}|${lc(r.courseTitle)}`);
      if (!courseId) throw new Error(`Course "${r.courseTitle}" not found for unit ${r.unitCode}`);
      let mod = await prisma.courseModule.findFirst({ where: { courseId, title: r.moduleTitle } });
      if (!mod) {
        const last = await prisma.courseModule.findFirst({
          where: { courseId },
          orderBy: { order: "desc" },
          select: { order: true },
        });
        mod = await prisma.courseModule.create({
          data: { courseId, title: r.moduleTitle.trim(), order: (last?.order ?? 0) + 1 },
        });
        res.createdIds.push({ type: "courseModule", id: mod.id });
      }
      const lastL = await prisma.lesson.findFirst({
        where: { moduleId: mod.id },
        orderBy: { order: "desc" },
        select: { order: true },
      });
      const t = r.contentType.toLowerCase();
      const l = await prisma.lesson.create({
        data: {
          moduleId: mod.id,
          title: r.lessonTitle.trim(),
          order: (lastL?.order ?? 0) + 1,
          contentType: t,
          contentUrl: r.contentUrl || null,
          contentBody: r.contentBody || null,
          durationMins: r.durationMins ? Number(r.durationMins) : null,
          isPublished: false,
          approvalStatus: "pending_review",
        },
      });
      res.createdIds.push({ type: "lesson", id: l.id });
      res.successRows++;
    } catch (e) {
      bad(res, line, e);
    }
  }
  void actor;
  return res;
}
export const learningContentImporter: Importer = { existing, commit };
