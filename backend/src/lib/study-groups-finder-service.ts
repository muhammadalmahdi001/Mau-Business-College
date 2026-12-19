// A44 COL019 — study groups: learners start small open study groups for a course, find groups with space, and get suggestions for classmates who are not in a study group yet.
import { prisma } from "./prisma.js";
import { groupProblems, groupHealth } from "./a44-col-rules.js";
import { fail, audit, mustOpenCourse, enrolledUserIds, namesOf, type Actor } from "./a44-kit.js";
import { addMember } from "./group-membership-management-service.js";

export async function create(
  actor: Actor,
  courseId: string,
  input: { name: string; description?: string; maxMembers?: number },
) {
  await mustOpenCourse(actor, courseId);
  if (!(await enrolledUserIds(courseId)).includes(actor.id))
    fail(403, "Only learners in this course can start a study group.");
  const max = input.maxMembers ?? 6;
  if (max > 12) fail(400, "Study groups hold at most 12 learners.");
  const p = groupProblems({ name: input.name, kind: "study", maxMembers: max });
  if (p.length) fail(400, p[0]);
  const mine = await prisma.a44GroupMember.findMany({
    where: { userId: actor.id, status: "active" },
    select: { groupId: true },
  });
  if (
    (await prisma.a44Group.count({
      where: {
        id: { in: mine.map((m) => m.groupId) },
        kind: "study",
        courseId,
        status: { not: "archived" },
      },
    })) >= 3
  )
    fail(409, "You can be in at most three study groups per course.");
  const g = await prisma.a44Group.create({
    data: {
      courseId,
      kind: "study",
      name: input.name.trim(),
      description: input.description ?? null,
      maxMembers: max,
      createdById: actor.id,
    },
  });
  await addMember(g.id, actor.id, "lead");
  await audit(actor.id, "col.study_group.create", "A44Group", g.id, { courseId });
  return g;
}
export async function discover(actor: Actor, courseId: string) {
  await mustOpenCourse(actor, courseId);
  const gs = await prisma.a44Group.findMany({
    where: { courseId, kind: "study", status: "open" },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const ms = await prisma.a44GroupMember.findMany({
    where: { groupId: { in: gs.map((g) => g.id) }, status: "active" },
    select: { groupId: true, userId: true },
  });
  return gs
    .map((g) => {
      const n = ms.filter((m) => m.groupId === g.id).length;
      return {
        id: g.id,
        name: g.name,
        description: g.description,
        members: n,
        spaces: g.maxMembers - n,
        joined: ms.some((m) => m.groupId === g.id && m.userId === actor.id),
      };
    })
    .filter((g) => g.spaces > 0 || g.joined);
}
/** Classmates with no study group in this course, so nobody studies alone by default. */
export async function suggestMates(actor: Actor, courseId: string) {
  await mustOpenCourse(actor, courseId);
  const users = await enrolledUserIds(courseId);
  const gs = await prisma.a44Group.findMany({
    where: { courseId, kind: "study", status: { not: "archived" } },
    select: { id: true },
  });
  const ms = await prisma.a44GroupMember.findMany({
    where: { groupId: { in: gs.map((g) => g.id) }, status: "active" },
    select: { userId: true },
  });
  const inGroup = new Set(ms.map((m) => m.userId));
  const free = users.filter((u) => !inGroup.has(u) && u !== actor.id).slice(0, 12);
  const names = await namesOf(free);
  return free.map((u) => ({ userId: u, name: names.get(u) ?? "Classmate" }));
}
export async function health(actor: Actor, courseId: string) {
  await mustOpenCourse(actor, courseId);
  const gs = await prisma.a44Group.findMany({
    where: { courseId, kind: "study", status: { not: "archived" } },
    take: 100,
  });
  const week = new Date(Date.now() - 7 * 86_400_000);
  const out = [];
  for (const g of gs) {
    const members = await prisma.a44GroupMember.count({
      where: { groupId: g.id, status: "active" },
    });
    const posts = await prisma.a44GroupPost.findMany({
      where: { groupId: g.id, postedAt: { gte: week } },
      select: { authorId: true },
    });
    out.push({
      id: g.id,
      name: g.name,
      members,
      posts7d: posts.length,
      state: groupHealth(members, posts.length, new Set(posts.map((p) => p.authorId)).size),
    });
  }
  return out;
}
