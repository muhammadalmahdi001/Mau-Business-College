// A37 DATA008 — assignment import. Assignments arrive as DRAFT (not visible to learners) with the dates and marks from the file; a trainer publishes them
// through the normal assignment flow. A past due date is refused because it would open already-late work.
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
  toDate,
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
  const have = new Set(
    (
      await prisma.assignment.findMany({
        where: { courseId: { in: [...cmap.values()] } },
        select: { courseId: true, title: true },
      })
    ).map((a) => `${a.courseId}|${lc(a.title)}`),
  );
  rows.forEach((r, i) => {
    const cid = cmap.get(`${lc(r.unitCode)}|${lc(r.courseTitle)}`);
    if (cid && have.has(`${cid}|${lc(r.title)}`))
      out.set(i + 2, "An assignment with this title already exists in the course");
  });
  return out;
}
export async function commit(actor: Actor, rows: Line[], now = new Date()): Promise<CommitResult> {
  const res = emptyResult();
  const cmap = await coursesFor(rows.map((x) => x.r));
  for (const { line, r } of rows) {
    try {
      const courseId = cmap.get(`${lc(r.unitCode)}|${lc(r.courseTitle)}`);
      if (!courseId) throw new Error(`Course "${r.courseTitle}" not found for unit ${r.unitCode}`);
      const dueAt = toDate(r.dueAt);
      if (dueAt.getTime() <= now.getTime()) throw new Error("The due date is in the past");
      const a = await prisma.assignment.create({
        data: {
          courseId,
          title: r.title.trim(),
          instructions: r.instructions.trim(),
          dueAt,
          totalMarks: Number(r.totalMarks),
          createdById: actor.id,
          status: "DRAFT",
          category: (r.category || "ASSIGNMENT").toUpperCase(),
        },
      });
      res.createdIds.push({ type: "assignment", id: a.id });
      res.successRows++;
    } catch (e) {
      bad(res, line, e);
    }
  }
  return res;
}
export const assignmentImporter: Importer = { existing, commit };
