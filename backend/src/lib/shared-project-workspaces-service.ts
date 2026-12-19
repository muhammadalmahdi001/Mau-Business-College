// A44 COL023 — shared project workspaces: a group board of tasks, notes, links and milestones with a controlled task flow (todo, doing, blocked, done), assignees, due dates and a progress figure; finished tasks count as contributions.
import { prisma } from "./prisma.js";
import { workItemProblems, taskMove, workspaceProgress, groupProblems } from "./a44-col-rules.js";
import {
  fail,
  audit,
  notify,
  mustTeachCourse,
  mustWriteGroup,
  mustBeInGroup,
  namesOf,
  activeMember,
  type Actor,
} from "./a44-kit.js";
import { addMember } from "./group-membership-management-service.js";
import { auto } from "./group-contribution-records-service.js";

export async function create(
  actor: Actor,
  courseId: string,
  input: { name: string; description?: string; memberIds: string[]; assignmentId?: string },
) {
  await mustTeachCourse(actor, courseId);
  const p = groupProblems({
    name: input.name,
    kind: "project",
    maxMembers: Math.max(input.memberIds.length, 2),
  });
  if (p.length) fail(400, p[0]);
  const g = await prisma.a44Group.create({
    data: {
      courseId,
      kind: "project",
      name: input.name.trim(),
      description: input.description ?? null,
      maxMembers: Math.max(8, input.memberIds.length),
      createdById: actor.id,
      assignmentId: input.assignmentId ?? null,
    },
  });
  input.memberIds.forEach(() => 0);
  for (const [i, u] of input.memberIds.entries())
    await addMember(g.id, u, i === 0 ? "lead" : "member");
  await audit(actor.id, "col.workspace.create", "A44Group", g.id, { courseId });
  return g;
}
export async function addItem(
  actor: Actor,
  groupId: string,
  input: {
    kind: string;
    title: string;
    body?: string;
    url?: string;
    assigneeId?: string;
    dueAt?: Date | null;
  },
) {
  await mustWriteGroup(actor, groupId);
  const p = workItemProblems(input);
  if (p.length) fail(400, p[0]);
  if (input.assigneeId && !(await activeMember(groupId, input.assigneeId)))
    fail(400, "The assignee is not in this group.");
  const it = await prisma.a44WorkItem.create({
    data: {
      groupId,
      kind: input.kind,
      title: input.title.trim(),
      body: input.body ?? null,
      url: input.url ?? null,
      assigneeId: input.assigneeId ?? null,
      dueAt: input.dueAt ?? null,
      createdById: actor.id,
    },
  });
  if (input.assigneeId && input.assigneeId !== actor.id)
    await notify(input.assigneeId, "New task for you", input.title);
  return it;
}
export async function move(actor: Actor, itemId: string, to: string) {
  const it = await prisma.a44WorkItem.findUnique({ where: { id: itemId } });
  if (!it || it.kind !== "task") return fail(404, "Task not found.");
  await mustWriteGroup(actor, it.groupId);
  if (!taskMove(it.status, to)) fail(409, `A ${it.status} task can't go to ${to}.`);
  const u = await prisma.a44WorkItem.update({ where: { id: it.id }, data: { status: to } });
  if (to === "done") await auto(it.groupId, it.assigneeId ?? actor.id, "task_done", it.id);
  return u;
}
export async function assign(actor: Actor, itemId: string, userId: string | null) {
  const it = await prisma.a44WorkItem.findUnique({ where: { id: itemId } });
  if (!it) return fail(404, "Item not found.");
  await mustWriteGroup(actor, it.groupId);
  if (userId && !(await activeMember(it.groupId, userId)))
    fail(400, "That person is not in this group.");
  return prisma.a44WorkItem.update({ where: { id: it.id }, data: { assigneeId: userId } });
}
export async function board(actor: Actor, groupId: string) {
  await mustBeInGroup(actor, groupId);
  const items = await prisma.a44WorkItem.findMany({
    where: { groupId },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  const names = await namesOf(items.map((i) => i.assigneeId).filter((x): x is string => !!x));
  const now = new Date();
  const col = (s: string) =>
    items
      .filter((i) => i.kind === "task" && i.status === s)
      .map((i) => ({
        id: i.id,
        title: i.title,
        assignee: i.assigneeId ? (names.get(i.assigneeId) ?? "Member") : null,
        dueAt: i.dueAt,
        overdue: !!i.dueAt && i.dueAt < now && i.status !== "done",
      }));
  return {
    progress: workspaceProgress(items),
    columns: { todo: col("todo"), doing: col("doing"), blocked: col("blocked"), done: col("done") },
    notes: items
      .filter((i) => i.kind === "note" || i.kind === "milestone")
      .map((i) => ({ id: i.id, kind: i.kind, title: i.title, body: i.body })),
    links: items
      .filter((i) => i.kind === "link")
      .map((i) => ({ id: i.id, title: i.title, url: i.url })),
  };
}
