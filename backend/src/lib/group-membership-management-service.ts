// A44 COL020 — group membership management: join, leave, add and remove people, change roles, keep a lead in every group, and a roster with join and leave history.
import { prisma } from "./prisma.js";
import { joinDecision, leaveDecision, GROUP_ROLES } from "./a44-col-rules.js";
import {
  fail,
  audit,
  notify,
  groupCtx,
  teachesCourse,
  mustOpenCourse,
  enrolledUserIds,
  namesOf,
  type Actor,
} from "./a44-kit.js";

async function activeCount(groupId: string) {
  return prisma.a44GroupMember.count({ where: { groupId, status: "active" } });
}
export async function addMember(groupId: string, userId: string, role = "member") {
  return prisma.a44GroupMember.upsert({
    where: { groupId_userId: { groupId, userId } },
    update: { status: "active", leftAt: null, role },
    create: { groupId, userId, role },
  });
}
export async function join(actor: Actor, groupId: string, oneGroupPerKind = true) {
  const g = await groupCtx(groupId);
  await mustOpenCourse(actor, g.courseId);
  if (!(await enrolledUserIds(g.courseId)).includes(actor.id))
    fail(403, "Only learners in this course can join its groups.");
  const mine = await prisma.a44GroupMember.findMany({
    where: { userId: actor.id, status: "active" },
    select: { groupId: true },
  });
  const same = await prisma.a44Group.count({
    where: {
      id: { in: mine.map((m) => m.groupId) },
      courseId: g.courseId,
      kind: g.kind,
      status: { not: "archived" },
    },
  });
  const d = joinDecision(
    g,
    await activeCount(groupId),
    mine.some((m) => m.groupId === groupId),
    same > 0,
    oneGroupPerKind && g.kind !== "brainstorm",
  );
  if (!d.ok) fail(409, d.reason ?? "You can't join this group.");
  const m = await addMember(groupId, actor.id);
  await audit(actor.id, "col.group.join", "A44Group", groupId, {});
  return m;
}
export async function leave(actor: Actor, groupId: string) {
  const g = await groupCtx(groupId);
  const m = await prisma.a44GroupMember.findFirst({
    where: { groupId, userId: actor.id, status: "active" },
  });
  if (!m) return fail(404, "You are not in this group.");
  if (g.status === "archived") fail(423, "This group is archived.");
  const leads = await prisma.a44GroupMember.count({
    where: { groupId, status: "active", role: "lead" },
  });
  const n = await activeCount(groupId);
  const d = leaveDecision(m.role, leads, n);
  await prisma.a44GroupMember.update({
    where: { id: m.id },
    data: { status: "left", leftAt: new Date() },
  });
  if (d.promote) {
    const next = await prisma.a44GroupMember.findFirst({
      where: { groupId, status: "active" },
      orderBy: { joinedAt: "asc" },
    });
    if (next) {
      await prisma.a44GroupMember.update({ where: { id: next.id }, data: { role: "lead" } });
      await notify(next.userId, "You are now group lead", `The previous lead left "${g.name}".`);
    }
  }
  await audit(actor.id, "col.group.leave", "A44Group", groupId, {});
  return { left: true };
}
export async function add(actor: Actor, groupId: string, userId: string, role = "member") {
  const g = await groupCtx(groupId);
  const staff = await teachesCourse(actor, g.courseId);
  const lead = await prisma.a44GroupMember.findFirst({
    where: { groupId, userId: actor.id, status: "active", role: "lead" },
  });
  if (!staff && !lead) fail(403, "Only trainers or the group lead can add people.");
  if (g.status === "archived") fail(423, "This group is archived.");
  if (!(GROUP_ROLES as readonly string[]).includes(role)) fail(400, "Unknown role.");
  if (!(await enrolledUserIds(g.courseId)).includes(userId))
    fail(400, "That person is not a learner in this course.");
  if ((await activeCount(groupId)) >= g.maxMembers) fail(409, "The group is full.");
  const m = await addMember(groupId, userId, role);
  await notify(userId, `Added to ${g.name}`, "You were added to a course group.");
  await audit(actor.id, "col.group.add", "A44Group", groupId, { userId });
  return m;
}
export async function remove(actor: Actor, groupId: string, userId: string) {
  const g = await groupCtx(groupId);
  if (!(await teachesCourse(actor, g.courseId))) fail(403, "Only trainers can remove people.");
  const m = await prisma.a44GroupMember.findFirst({ where: { groupId, userId, status: "active" } });
  if (!m) return fail(404, "That person is not an active member.");
  await prisma.a44GroupMember.update({
    where: { id: m.id },
    data: { status: "removed", leftAt: new Date() },
  });
  await notify(userId, `Removed from ${g.name}`, "A trainer removed you from this group.");
  await audit(actor.id, "col.group.remove", "A44Group", groupId, { userId });
  return { removed: true };
}
export async function setRole(actor: Actor, groupId: string, userId: string, role: string) {
  const g = await groupCtx(groupId);
  if (!(GROUP_ROLES as readonly string[]).includes(role)) fail(400, "Unknown role.");
  const staff = await teachesCourse(actor, g.courseId);
  const lead = await prisma.a44GroupMember.findFirst({
    where: { groupId, userId: actor.id, status: "active", role: "lead" },
  });
  if (!staff && !lead) fail(403, "Only trainers or the group lead can change roles.");
  const m = await prisma.a44GroupMember.findFirst({ where: { groupId, userId, status: "active" } });
  if (!m) return fail(404, "Not an active member.");
  if (
    m.role === "lead" &&
    role !== "lead" &&
    (await prisma.a44GroupMember.count({ where: { groupId, status: "active", role: "lead" } })) <= 1
  )
    fail(409, "Make someone else lead first.");
  return prisma.a44GroupMember.update({ where: { id: m.id }, data: { role } });
}
export async function roster(actor: Actor, groupId: string, history = false) {
  const g = await groupCtx(groupId);
  const staff = await teachesCourse(actor, g.courseId);
  const mine = await prisma.a44GroupMember.findFirst({
    where: { groupId, userId: actor.id, status: "active" },
  });
  if (!staff && !mine) fail(403, "You are not a member of this group.");
  const rows = await prisma.a44GroupMember.findMany({
    where: { groupId, ...(history && staff ? {} : { status: "active" }) },
    orderBy: { joinedAt: "asc" },
  });
  const names = await namesOf(rows.map((r) => r.userId));
  return {
    group: { id: g.id, name: g.name, maxMembers: g.maxMembers, status: g.status },
    members: rows.map((r) => ({
      userId: r.userId,
      name: names.get(r.userId) ?? "Learner",
      role: r.role,
      status: r.status,
      joinedAt: r.joinedAt,
      leftAt: r.leftAt,
    })),
  };
}
export async function mineGroups(actor: Actor, courseId?: string) {
  const ms = await prisma.a44GroupMember.findMany({
    where: { userId: actor.id, status: "active" },
    take: 200,
  });
  const gs = await prisma.a44Group.findMany({
    where: { id: { in: ms.map((m) => m.groupId) }, ...(courseId ? { courseId } : {}) },
  });
  return gs.map((g) => ({
    id: g.id,
    name: g.name,
    kind: g.kind,
    courseId: g.courseId,
    status: g.status,
    role: ms.find((m) => m.groupId === g.id)?.role,
  }));
}
