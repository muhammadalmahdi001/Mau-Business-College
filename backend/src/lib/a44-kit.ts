// A44 — shared helpers for the COL, DEV, EXTN and MOB services. Re-exports the A43 kit and adds forum, group and extension guards.
export * from "./a43-kit.js";
import { prisma } from "./prisma.js";
import { fail, isStaffRole, mustBeRole, type Actor } from "./a43-kit.js";
import { canAccessCourseContent, canTeachCourse } from "./course-access.js";

export const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"] as const;
export const DEV_ROLES = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"] as const;
export const MODERATORS = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "QA_OFFICER",
  "REGISTRAR",
] as const;
export const mustBeAdmin = (a: Actor) =>
  mustBeRole(a, ADMINS, "This is for platform administrators.");
export const mustBeDev = (a: Actor) =>
  mustBeRole(a, DEV_ROLES, "This is for platform administrators and QA.");
export const bounded = (n: number | undefined, def: number, lo: number, hi: number) =>
  Math.min(Math.max(Math.trunc(Number.isFinite(n as number) ? (n as number) : def), lo), hi);
export const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const asObj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export type TopicCtx = {
  id: string;
  forumId: string;
  courseId: string;
  title: string;
  kind: string;
  createdById: string;
  locked: boolean;
  restrictedTo: string[];
  anonymousMode: string;
  graded: boolean;
  gradeMax: number;
  dueAt: Date | null;
  rubric: unknown;
  retentionDays: number | null;
  retentionAction: string;
  archivedAt: Date | null;
};
export async function topicCtx(topicId: string): Promise<TopicCtx> {
  const t = await prisma.a44Topic.findUnique({ where: { id: topicId } });
  if (!t) return fail(404, "Discussion topic not found.");
  return { ...t, restrictedTo: asArray<string>(t.restrictedTo) };
}
export async function teachesCourse(actor: Actor, courseId: string) {
  if ((MODERATORS as readonly string[]).includes(actor.role)) return true;
  return actor.role === "TRAINER" && (await canTeachCourse(actor, courseId));
}
export async function mustTeachCourse(actor: Actor, courseId: string) {
  if (!(await teachesCourse(actor, courseId))) fail(403, "You don't teach this course.");
}
export async function mustOpenCourse(actor: Actor, courseId: string) {
  if (!(await canAccessCourseContent(actor, courseId))) fail(403, "You can't open this course.");
}
export const staff = isStaffRole;

export type GroupCtx = {
  id: string;
  courseId: string;
  kind: string;
  name: string;
  maxMembers: number;
  status: string;
  createdById: string;
  assignmentId: string | null;
  archivedAt: Date | null;
};
export async function groupCtx(groupId: string): Promise<GroupCtx> {
  const g = await prisma.a44Group.findUnique({ where: { id: groupId } });
  return g ?? fail(404, "Group not found.");
}
export async function activeMember(groupId: string, userId: string) {
  return prisma.a44GroupMember.findFirst({ where: { groupId, userId, status: "active" } });
}
/** A member of the group, or staff who teach its course. */
export async function mustBeInGroup(actor: Actor, groupId: string) {
  const g = await groupCtx(groupId);
  if (await teachesCourse(actor, g.courseId)) return { group: g, member: null, staff: true };
  const m = await activeMember(groupId, actor.id);
  if (!m) return fail(403, "You are not a member of this group.");
  return { group: g, member: m, staff: false };
}
export async function mustWriteGroup(actor: Actor, groupId: string) {
  const r = await mustBeInGroup(actor, groupId);
  if (r.group.status === "archived") fail(423, "This group is archived and read-only.");
  return r;
}
export const nameOfUser = async (userId: string) =>
  (await prisma.student.findUnique({ where: { userId }, select: { fullName: true } }))?.fullName ??
  (await prisma.trainer.findUnique({ where: { userId }, select: { fullName: true } }))?.fullName ??
  "A member";

export const j = (v: unknown) => v as never;
import { enrolledStudentIds, userIdOfStudent } from "./a43-kit.js";
import { groupsOf } from "./a43-kit.js";
import type { Audience } from "./a44-col-rules.js";
/** Everything a restriction can match against for one signed-in user. */
export async function audienceOf(actor: Actor): Promise<Audience> {
  const [groups, mem] = await Promise.all([
    groupsOf(actor.id),
    prisma.a44GroupMember.findMany({
      where: { userId: actor.id, status: "active" },
      select: { groupId: true },
      take: 200,
    }),
  ]);
  return { userId: actor.id, role: actor.role, groups, groupIds: mem.map((m) => m.groupId) };
}
export async function namesOf(userIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)];
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const [st, tr] = await Promise.all([
    prisma.student.findMany({
      where: { userId: { in: ids } },
      select: { userId: true, fullName: true },
    }),
    prisma.trainer.findMany({
      where: { userId: { in: ids } },
      select: { userId: true, fullName: true },
    }),
  ]);
  for (const s of st) out.set(s.userId, s.fullName);
  for (const t of tr) if (!out.has(t.userId)) out.set(t.userId, t.fullName);
  return out;
}
export async function enrolledUserIds(courseId: string): Promise<string[]> {
  const sids = await enrolledStudentIds(courseId);
  const out: string[] = [];
  const rows = await prisma.student.findMany({
    where: { id: { in: sids } },
    select: { userId: true },
  });
  for (const r of rows) out.push(r.userId);
  return out;
}
export { userIdOfStudent };
export const QA_ROLES = ["SUPER_ADMIN", "QA_OFFICER", "AUDITOR"] as const;
