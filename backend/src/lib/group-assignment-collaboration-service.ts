// A44 COL021 — group assignment collaboration: staff link a group to a group assignment, members prepare a shared answer and one member submits for everyone; each member gets a real submission and a contribution split is recorded.
import { prisma } from "./prisma.js";
import { submissionDecision, contributionShares } from "./a44-col-rules.js";
import {
  fail,
  audit,
  notify,
  j,
  groupCtx,
  teachesCourse,
  mustWriteGroup,
  mustBeInGroup,
  type Actor,
} from "./a44-kit.js";

export async function link(actor: Actor, groupId: string, assignmentId: string) {
  const g = await groupCtx(groupId);
  if (!(await teachesCourse(actor, g.courseId)))
    fail(403, "Only trainers link groups to assignments.");
  const a = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { id: true, courseId: true, mode: true },
  });
  if (!a || a.courseId !== g.courseId) return fail(404, "That assignment is not in this course.");
  if (a.mode !== "GROUP") fail(409, "This assignment is not a group assignment.");
  const l = await prisma.a44GroupAssignmentLink.upsert({
    where: { groupId_assignmentId: { groupId, assignmentId } },
    update: {},
    create: { groupId, assignmentId, shares: j([]) },
  });
  await prisma.a44Group.update({ where: { id: groupId }, data: { assignmentId } });
  await audit(actor.id, "col.group_assignment.link", "A44Group", groupId, { assignmentId });
  return l;
}
export async function mine(actor: Actor) {
  const ms = await prisma.a44GroupMember.findMany({
    where: { userId: actor.id, status: "active" },
    select: { groupId: true },
  });
  const links = await prisma.a44GroupAssignmentLink.findMany({
    where: { groupId: { in: ms.map((m) => m.groupId) } },
  });
  const as = await prisma.assignment.findMany({
    where: { id: { in: links.map((l) => l.assignmentId) } },
    select: { id: true, title: true, dueAt: true },
  });
  return links.map((l) => ({
    groupId: l.groupId,
    assignment: as.find((a) => a.id === l.assignmentId),
    submitted: !!l.submittedAt,
    submittedAt: l.submittedAt,
  }));
}
export async function submit(
  actor: Actor,
  groupId: string,
  assignmentId: string,
  textAnswer: string,
) {
  const { group, member } = await mustWriteGroup(actor, groupId);
  const l = await prisma.a44GroupAssignmentLink.findUnique({
    where: { groupId_assignmentId: { groupId, assignmentId } },
  });
  const a = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { dueAt: true, cutoffAt: true, title: true },
  });
  const d = submissionDecision(group, !!member, !!l, !!l?.submittedAt, a?.dueAt ?? null);
  if (!d.ok) fail(409, d.reason ?? "Can't submit.");
  if (a?.cutoffAt && new Date() > a.cutoffAt) fail(409, "The cutoff has passed.");
  if (textAnswer.trim().length < 20)
    fail(400, "Write the group's answer (at least 20 characters).");
  const ms = await prisma.a44GroupMember.findMany({
    where: { groupId, status: "active" },
    select: { userId: true },
  });
  const rows = await prisma.a44Contribution.findMany({
    where: { groupId },
    select: { userId: true, kind: true, units: true },
  });
  const shares = contributionShares(
    rows,
    ms.map((m) => m.userId),
  );
  for (const m of ms) {
    const exists = await prisma.submission.findFirst({
      where: { assignmentId, studentUserId: m.userId },
      select: { id: true },
    });
    if (!exists)
      await prisma.submission.create({
        data: {
          assignmentId,
          studentUserId: m.userId,
          textAnswer: `${textAnswer}\n\n[Group submission by ${group.name}]`,
          isLate: d.late,
        },
      });
    await notify(
      m.userId,
      `Group work submitted: ${a?.title ?? "assignment"}`,
      d.late ? "Submitted after the due date." : "Submitted on time.",
    );
  }
  await prisma.a44GroupAssignmentLink.update({
    where: { id: l!.id },
    data: {
      submittedById: actor.id,
      submittedAt: new Date(),
      submissionRef: `${ms.length} submissions`,
      shares: j(shares),
    },
  });
  await audit(actor.id, "col.group_assignment.submit", "A44Group", groupId, {
    assignmentId,
    members: ms.length,
    late: d.late,
  });
  return { submitted: ms.length, late: d.late, shares };
}
export async function status(actor: Actor, groupId: string) {
  await mustBeInGroup(actor, groupId);
  const links = await prisma.a44GroupAssignmentLink.findMany({ where: { groupId } });
  return links.map((l) => ({
    assignmentId: l.assignmentId,
    submitted: !!l.submittedAt,
    submittedById: l.submittedById,
    shares: l.shares,
  }));
}
