// A44 EXTN010 — custom report definitions: staff save a report as an entity, columns, filters and sort (all checked against an allow-list), run it against live data, and export it as a table.
import { prisma } from "./prisma.js";
import {
  reportDefProblems,
  REPORT_ENTITIES,
  applyFilters,
  project,
  sortRows,
  type Filter,
} from "./a44-extn-rules.js";
import { fail, audit, j, isStaffRole, asArray, asTableOf, type Actor } from "./a44-kit.js";

export const entities = () =>
  Object.entries(REPORT_ENTITIES).map(([entity, columns]) => ({ entity, columns }));
export async function define(
  actor: Actor,
  d: {
    name: string;
    entity: string;
    columns: string[];
    filters?: Filter[];
    sortBy?: string;
    shared?: boolean;
  },
) {
  if (!isStaffRole(actor.role)) fail(403, "Staff only.");
  const p = reportDefProblems({ ...d, filters: d.filters ?? [] });
  if (p.length) fail(400, p[0]);
  if ((await prisma.a44ReportDef.count({ where: { ownerId: actor.id } })) >= 50)
    fail(409, "You can save at most 50 reports.");
  const r = await prisma.a44ReportDef.create({
    data: {
      name: d.name.trim(),
      entity: d.entity,
      columns: j(d.columns),
      filters: j(d.filters ?? []),
      sortBy: d.sortBy ?? null,
      ownerId: actor.id,
      shared: !!d.shared,
    },
  });
  await audit(actor.id, "extn.report.define", "A44ReportDef", r.id, { entity: d.entity });
  return r;
}
export async function list(actor: Actor) {
  if (!isStaffRole(actor.role)) fail(403, "Staff only.");
  return prisma.a44ReportDef.findMany({
    where: { OR: [{ ownerId: actor.id }, { shared: true }] },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
}
async function source(entity: string): Promise<Record<string, unknown>[]> {
  if (entity === "students")
    return prisma.student.findMany({
      take: 5000,
      select: {
        regNo: true,
        fullName: true,
        intake: true,
        programmeId: true,
        status: true,
      } as never,
    }) as never;
  if (entity === "courses")
    return prisma.course.findMany({
      take: 5000,
      select: { title: true, code: true, unitId: true, createdAt: true } as never,
    }) as never;
  if (entity === "enrolments")
    return prisma.enrollment.findMany({
      take: 5000,
      select: {
        studentId: true,
        unitId: true,
        semester: true,
        status: true,
        finalGrade: true,
      } as never,
    }) as never;
  return prisma.submission.findMany({
    take: 5000,
    select: {
      assignmentId: true,
      studentUserId: true,
      score: true,
      isLate: true,
      submittedAt: true,
    } as never,
  }) as never;
}
export async function run(actor: Actor, id: string, limit = 500) {
  if (!isStaffRole(actor.role)) fail(403, "Staff only.");
  const d = await prisma.a44ReportDef.findUnique({ where: { id } });
  if (!d || (d.ownerId !== actor.id && !d.shared)) return fail(404, "Report not found.");
  const rows = project(
    sortRows(applyFilters(await source(d.entity), asArray<Filter>(d.filters)), d.sortBy),
    asArray<string>(d.columns),
  );
  await audit(actor.id, "extn.report.run", "A44ReportDef", id, { rows: rows.length });
  return {
    name: d.name,
    entity: d.entity,
    total: rows.length,
    rows: rows.slice(0, Math.min(limit, 5000)),
    columns: d.columns,
  };
}
export async function table(actor: Actor, id: string) {
  const r = await run(actor, id, 5000);
  return asTableOf(
    `extn-report-${id.slice(-6)}`,
    r.name,
    asArray<string>(r.columns).map((c) => ({ key: c, label: c })),
    r.rows as Record<string, unknown>[],
  );
}
export async function remove(actor: Actor, id: string) {
  const d = await prisma.a44ReportDef.findUnique({ where: { id } });
  if (!d || d.ownerId !== actor.id) return fail(404, "Report not found.");
  await prisma.a44ReportDef.delete({ where: { id } });
  return { removed: true };
}
