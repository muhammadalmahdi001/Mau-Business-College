// A44 COL034 — collaborative brainstorming tools: a group board where members add ideas, vote once per idea (not for their own), see the ranking, and a trainer or lead can cluster similar ideas automatically.
import { prisma } from "./prisma.js";
import { ideaProblems, rankIdeas, clusterIdeas, groupProblems } from "./a44-col-rules.js";
import {
  fail,
  mustTeachCourse,
  mustWriteGroup,
  mustBeInGroup,
  namesOf,
  type Actor,
} from "./a44-kit.js";
import { addMember } from "./group-membership-management-service.js";
import { auto } from "./group-contribution-records-service.js";

export async function openBoard(actor: Actor, courseId: string, name: string, memberIds: string[]) {
  await mustTeachCourse(actor, courseId);
  const p = groupProblems({ name, kind: "brainstorm", maxMembers: Math.max(2, memberIds.length) });
  if (p.length) fail(400, p[0]);
  const g = await prisma.a44Group.create({
    data: {
      courseId,
      kind: "brainstorm",
      name: name.trim(),
      maxMembers: Math.max(10, memberIds.length),
      createdById: actor.id,
    },
  });
  for (const u of memberIds) await addMember(g.id, u);
  return g;
}
export async function addIdea(actor: Actor, groupId: string, text: string) {
  await mustWriteGroup(actor, groupId);
  const p = ideaProblems(text);
  if (p.length) fail(400, p[0]);
  const n = await prisma.a44Idea.count({ where: { groupId, authorId: actor.id } });
  if (n >= 30) fail(409, "You have reached 30 ideas on this board.");
  const i = await prisma.a44Idea.create({
    data: { groupId, authorId: actor.id, text: text.trim() },
  });
  await auto(groupId, actor.id, "idea", i.id);
  return i;
}
export async function vote(actor: Actor, ideaId: string) {
  const i = await prisma.a44Idea.findUnique({ where: { id: ideaId } });
  if (!i) return fail(404, "Idea not found.");
  await mustWriteGroup(actor, i.groupId);
  if (i.authorId === actor.id) fail(400, "You can't vote for your own idea.");
  const had = await prisma.a44IdeaVote.findUnique({
    where: { ideaId_userId: { ideaId, userId: actor.id } },
  });
  if (had) {
    await prisma.a44IdeaVote.delete({ where: { id: had.id } });
    return prisma.a44Idea.update({ where: { id: ideaId }, data: { votes: { decrement: 1 } } });
  }
  await prisma.a44IdeaVote.create({ data: { ideaId, userId: actor.id } });
  return prisma.a44Idea.update({ where: { id: ideaId }, data: { votes: { increment: 1 } } });
}
export async function board(actor: Actor, groupId: string, grouped = false) {
  await mustBeInGroup(actor, groupId);
  const ideas = await prisma.a44Idea.findMany({ where: { groupId }, take: 500 });
  const names = await namesOf(ideas.map((i) => i.authorId));
  const mine = new Set(
    (
      await prisma.a44IdeaVote.findMany({
        where: { userId: actor.id, ideaId: { in: ideas.map((i) => i.id) } },
      })
    ).map((v) => v.ideaId),
  );
  const rows = rankIdeas(ideas).map((i) => ({
    id: i.id,
    text: i.text,
    author: names.get(i.authorId) ?? "Member",
    votes: i.votes,
    votedByMe: mine.has(i.id),
    cluster: i.cluster,
  }));
  return grouped
    ? {
        clusters: clusterIdeas(ideas.map((i) => ({ id: i.id, text: i.text }))).map((c) => ({
          label: c.label,
          ideas: rows.filter((r) => c.ids.includes(r.id)),
        })),
      }
    : { ideas: rows };
}
export async function applyClusters(actor: Actor, groupId: string) {
  const { staff, member } = await mustWriteGroup(actor, groupId);
  if (!staff && member?.role !== "lead")
    fail(403, "Only a trainer or the group lead can cluster ideas.");
  const ideas = await prisma.a44Idea.findMany({ where: { groupId }, take: 500 });
  const cl = clusterIdeas(ideas.map((i) => ({ id: i.id, text: i.text })));
  for (const c of cl)
    await prisma.a44Idea.updateMany({ where: { id: { in: c.ids } }, data: { cluster: c.label } });
  return { clusters: cl.length };
}
