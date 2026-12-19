// A44 COL018 — group discussion spaces: staff create private spaces for groups (or split a class into balanced groups automatically); members post and read inside their own space only.
import { prisma } from "./prisma.js";
import { groupProblems, autoGroups } from "./a44-col-rules.js";
import {
  fail,
  audit,
  notify,
  mustTeachCourse,
  mustBeInGroup,
  mustWriteGroup,
  enrolledUserIds,
  namesOf,
  type Actor,
} from "./a44-kit.js";
import { addMember } from "./group-membership-management-service.js";
import { moderateChat } from "./a43-live-rules.js";

export async function create(
  actor: Actor,
  courseId: string,
  input: { name: string; description?: string; maxMembers?: number; memberIds?: string[] },
) {
  await mustTeachCourse(actor, courseId);
  const max = input.maxMembers ?? 8;
  const p = groupProblems({ name: input.name, kind: "group", maxMembers: max });
  if (p.length) fail(400, p[0]);
  const g = await prisma.a44Group.create({
    data: {
      courseId,
      kind: "group",
      name: input.name.trim(),
      description: input.description ?? null,
      maxMembers: max,
      createdById: actor.id,
    },
  });
  for (const u of (input.memberIds ?? []).slice(0, max)) await addMember(g.id, u);
  await audit(actor.id, "col.group.create", "A44Group", g.id, { courseId });
  return g;
}
export async function autoSplit(
  actor: Actor,
  courseId: string,
  size: number,
  namePrefix: string,
  seed = "a44",
) {
  await mustTeachCourse(actor, courseId);
  if (size < 2 || size > 20) fail(400, "Group size must be 2 to 20.");
  const users = await enrolledUserIds(courseId);
  if (users.length < 2) fail(409, "Not enough enrolled learners.");
  const parts = autoGroups(users, size, seed);
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const g = await prisma.a44Group.create({
      data: {
        courseId,
        kind: "group",
        name: `${namePrefix} ${i + 1}`,
        maxMembers: Math.max(size + 1, parts[i].length),
        createdById: actor.id,
      },
    });
    for (const u of parts[i]) {
      await addMember(g.id, u, "member");
      await notify(u, `You are in ${g.name}`, "Open your group space to start.");
    }
    out.push({ id: g.id, name: g.name, members: parts[i].length });
  }
  await audit(actor.id, "col.group.auto_split", "Course", courseId, { groups: out.length });
  return out;
}
export async function post(actor: Actor, groupId: string, body: string) {
  const { group, member } = await mustWriteGroup(actor, groupId);
  const last = await prisma.a44GroupPost.findFirst({
    where: { groupId, authorId: actor.id },
    orderBy: { postedAt: "desc" },
    select: { postedAt: true },
  });
  const m = moderateChat(body, actor.id, last?.postedAt ?? null, member ? "STUDENT" : "TRAINER", {
    slowModeMs: 1500,
    maxLength: 4000,
    blocked: [],
    mutedUserIds: [],
    maxLinksPerMessage: 5,
  });
  if (!m.ok) fail(400, m.reason ?? "That message can't be posted.");
  const row = await prisma.a44GroupPost.create({
    data: { groupId, authorId: actor.id, body: m.text },
  });
  const others = await prisma.a44GroupMember.findMany({
    where: { groupId, status: "active", userId: { not: actor.id } },
    select: { userId: true },
    take: 100,
  });
  for (const o of others)
    await notify(o.userId, `New message in ${group.name}`, m.text.slice(0, 100));
  return row;
}
export async function posts(actor: Actor, groupId: string, after?: Date) {
  await mustBeInGroup(actor, groupId);
  const rows = await prisma.a44GroupPost.findMany({
    where: { groupId, ...(after ? { postedAt: { gt: after } } : {}) },
    orderBy: { postedAt: "asc" },
    take: 200,
  });
  const names = await namesOf(rows.map((r) => r.authorId));
  return rows.map((r) => ({
    id: r.id,
    author: names.get(r.authorId) ?? "A member",
    mine: r.authorId === actor.id,
    body: r.body,
    postedAt: r.postedAt,
  }));
}
