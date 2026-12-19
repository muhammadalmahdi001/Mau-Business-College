// A41 ANA — shared by the eight analytics services: who may read analytics, which courses they cover, and the common table shape.
import { prisma } from "./prisma.js";
import { fail, scopeOf, mustBeRole, type Actor } from "./a41-kit.js";
import type { Table } from "./a41-ana-rules.js";
export const ANALYTICS_ROLES = [
  "TRAINER",
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "PROGRAMME_COORDINATOR",
  "DEPARTMENT_HEAD",
  "QA_OFFICER",
  "AUDITOR",
  "COUNSELLOR",
];
export const ADMIN_ONLY = ["SUPER_ADMIN", "ICT_ADMIN"];
export const mustRead = (a: Actor) => mustBeRole(a, ANALYTICS_ROLES, "Analytics are for staff.");
/** Courses the caller may analyse. A trainer sees only the courses they teach; oversight roles see all. */
export async function courseIdsFor(actor: Actor, courseId?: string): Promise<string[] | null> {
  mustRead(actor);
  const s = await scopeOf(actor);
  if (courseId) {
    if (!s.all && !s.courseIds.includes(courseId))
      return fail(403, "You can only see analytics for courses you teach.");
    return [courseId];
  }
  return s.all ? null : s.courseIds;
}
export async function enrolledUsers(courseId: string) {
  const rows = await prisma.enrollment.findMany({
    where: { courseId, status: { not: "withdrawn" } },
    select: { student: { select: { id: true, userId: true, fullName: true } } },
    take: 5000,
  });
  const seen = new Map(rows.map((r) => [r.student.userId, r.student]));
  return [...seen.values()];
}
export const table = (
  key: string,
  title: string,
  columns: Table["columns"],
  rows: Record<string, unknown>[],
  note?: string,
): Table => ({ key, title, columns, rows, generatedAt: new Date(), note });
