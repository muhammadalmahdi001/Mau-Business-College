// A34 STU030 — peer collaboration, completing the earlier study-group feature: groups get a size limit, a description and an open/closed state; a learner must be enrolled, can be in three groups per course; leaving hands the group to the longest-standing member; notes are kept apart from chat. contentRouter's /study-groups routes call these rules.
import { prisma } from "./prisma.js";
import { groupPostProblem, groupProblem, joinProblem, nextOwner } from "./a34-stu-rules.js";
import { audit, fail, myCourses, notify } from "./a34-kit.js";

const NOTE = "[note] ";
const inCourse = async (userId: string, courseId: string) =>
  (await myCourses(userId).catch(() => ({ courses: [] as { courseId: string }[] }))).courses.some(
    (c) => c.courseId === courseId,
  );
async function groupsIn(userId: string, courseId: string) {
  const ms = await prisma.studyGroupMembership.findMany({
    where: { userId },
    select: { groupId: true },
  });
  const gs = await prisma.studyGroup.findMany({
    where: { id: { in: ms.map((m) => m.groupId) }, courseId },
    select: { id: true },
  });
  const metas = await prisma.studyGroupMeta.findMany({
    where: { groupId: { in: gs.map((g) => g.id) }, status: "closed" },
    select: { groupId: true },
  });
  return gs.length - metas.length;
}
export const metaOf = async (groupId: string) =>
  (await prisma.studyGroupMeta.findUnique({ where: { groupId } })) ?? {
    groupId,
    description: null as string | null,
    maxMembers: 8,
    status: "open",
  };
/** Called by POST /content/study-groups before the group is created. */
export async function checkCreate(
  userId: string,
  input: { courseId: string; name: string; description?: string | null; maxMembers?: number },
) {
  if (!(await inCourse(userId, input.courseId)))
    fail(403, "You can create groups for courses you are enrolled in.");
  const bad = groupProblem({
    name: input.name,
    maxMembers: input.maxMembers ?? 8,
    description: input.description,
    groupsInCourse: await groupsIn(userId, input.courseId),
  });
  if (bad) fail(400, bad);
}
export async function afterCreate(
  userId: string,
  groupId: string,
  input: { description?: string | null; maxMembers?: number },
) {
  await prisma.studyGroupMeta.upsert({
    where: { groupId },
    create: {
      groupId,
      description: input.description?.trim() || null,
      maxMembers: input.maxMembers ?? 8,
    },
    update: {},
  });
  await audit(userId, "STUDY_GROUP_CREATED", "StudyGroup", groupId);
}
/** Called by POST /content/study-groups/:id/join. */
export async function checkJoin(userId: string, groupId: string) {
  const g = await prisma.studyGroup.findUnique({ where: { id: groupId } });
  if (!g) return fail(404, "Group not found.");
  const m = await metaOf(groupId);
  const members = await prisma.studyGroupMembership.findMany({ where: { groupId } });
  const bad = joinProblem({
    status: m.status,
    members: members.length,
    max: m.maxMembers,
    alreadyIn: members.some((x) => x.userId === userId),
    enrolled: await inCourse(userId, g.courseId),
    groupsInCourse: await groupsIn(userId, g.courseId),
  });
  if (bad) fail(409, bad);
  for (const x of members)
    await notify(x.userId, `New member in ${g.name}`, "A classmate joined your study group.");
}
export async function checkPost(
  userId: string,
  groupId: string,
  body: string,
  kind: "message" | "note",
) {
  const bad = groupPostProblem(body, kind);
  if (bad) fail(400, bad);
  if ((await metaOf(groupId)).status === "closed") fail(409, "This group is closed.");
  return kind === "note" ? NOTE + body.trim() : body.trim();
}
export const decodePost = (b: string) =>
  b.startsWith(NOTE)
    ? { kind: "note" as const, body: b.slice(NOTE.length) }
    : { kind: "message" as const, body: b };
export async function openGroups(userId: string, courseId: string) {
  if (!(await inCourse(userId, courseId)))
    fail(403, "You can see groups for courses you are enrolled in.");
  const gs = await prisma.studyGroup.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    include: { members: true },
    take: 50,
  });
  const metas = new Map(
    (await prisma.studyGroupMeta.findMany({ where: { groupId: { in: gs.map((g) => g.id) } } })).map(
      (m) => [m.groupId, m],
    ),
  );
  return gs
    .map((g) => {
      const m = metas.get(g.id);
      const max = m?.maxMembers ?? 8;
      return {
        id: g.id,
        name: g.name,
        description: m?.description ?? null,
        status: m?.status ?? "open",
        members: g.members.length,
        maxMembers: max,
        joined: g.members.some((x) => x.userId === userId),
        owner: g.createdById === userId,
        full: g.members.length >= max,
      };
    })
    .filter((g) => g.status === "open" || g.joined);
}
export async function leaveGroup(userId: string, groupId: string) {
  const g = await prisma.studyGroup.findUnique({
    where: { id: groupId },
    include: { members: true },
  });
  if (!g) return fail(404, "Group not found.");
  const me = g.members.find((m) => m.userId === userId);
  if (!me) return fail(404, "You are not in this group.");
  await prisma.studyGroupMembership.delete({ where: { id: me.id } });
  if (g.createdById === userId) {
    const next = nextOwner(
      g.members.map((m) => ({ studentUserId: m.userId, role: "member", joinedAt: m.joinedAt })),
      userId,
    );
    if (next)
      await prisma.studyGroup.update({ where: { id: groupId }, data: { createdById: next } });
    else
      await prisma.studyGroupMeta.upsert({
        where: { groupId },
        create: { groupId, status: "closed" },
        update: { status: "closed" },
      });
  }
  return { left: true };
}
export async function closeGroup(userId: string, groupId: string) {
  const g = await prisma.studyGroup.findUnique({ where: { id: groupId } });
  if (!g || g.createdById !== userId) return fail(403, "Only the group's owner can close it.");
  await prisma.studyGroupMeta.upsert({
    where: { groupId },
    create: { groupId, status: "closed" },
    update: { status: "closed", updatedAt: new Date() },
  });
  return { closed: true };
}
export async function feed(userId: string, groupId: string) {
  if (
    !(await prisma.studyGroupMembership.findUnique({
      where: { groupId_userId: { groupId, userId } },
    }))
  )
    fail(403, "Only members can see this group.");
  const posts = await prisma.studyGroupPost.findMany({
    where: { groupId },
    orderBy: { postedAt: "desc" },
    take: 100,
  });
  return {
    posts: posts.map((p) => ({
      id: p.id,
      authorId: p.authorId,
      postedAt: p.postedAt,
      ...decodePost(p.body),
    })),
    meta: await metaOf(groupId),
  };
}
