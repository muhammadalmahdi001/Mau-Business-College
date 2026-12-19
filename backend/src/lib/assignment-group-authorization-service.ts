// A33 ASN032 — group submission authorisation: before one member hands in for the group, every other member must authorise them. groupHandInBlock is the gate.
import { prisma } from "./prisma.js";
import { groupAuthBlock, groupAuthState } from "./a33-assignment-rules.js";
import { audit, fail, notify } from "./a33-kit.js";

async function membersOf(groupId: string) {
  const g = await prisma.assignmentGroup.findUnique({
    where: { id: groupId },
    include: { members: true },
  });
  if (!g) return fail(404, "Group not found.");
  return g;
}
export async function requestAuthorizations(groupId: string, submitterUserId: string) {
  const g = await membersOf(groupId);
  const ids = g.members.map((m) => m.studentUserId);
  if (!ids.includes(submitterUserId)) fail(403, "You are not in this group.");
  const others = ids.filter((m) => m !== submitterUserId);
  if (!others.length) fail(409, "You are the only member; no authorisation is needed.");
  await prisma.assignmentGroupAuthorization.createMany({
    data: others.map((m) => ({
      assignmentId: g.assignmentId,
      groupId,
      memberUserId: m,
      submitterUserId,
    })),
    skipDuplicates: true,
  });
  for (const m of others)
    await notify(
      m,
      "Group hand-in authorisation",
      `${g.name}: a group member asks you to authorise them to hand in the group's work.`,
    );
  await audit(submitterUserId, "GROUP_AUTH_REQUESTED", "AssignmentGroup", groupId);
  return groupAuthStatus(groupId, submitterUserId);
}
export async function respondToAuthorization(
  groupId: string,
  submitterUserId: string,
  memberUserId: string,
  authorize: boolean,
) {
  const row = await prisma.assignmentGroupAuthorization.findUnique({
    where: { groupId_memberUserId_submitterUserId: { groupId, memberUserId, submitterUserId } },
  });
  if (!row) return fail(404, "There is no authorisation request for you.");
  if (row.status !== "pending") fail(409, "You already answered this request.");
  await audit(
    memberUserId,
    authorize ? "GROUP_AUTH_GIVEN" : "GROUP_AUTH_DECLINED",
    "AssignmentGroupAuthorization",
    row.id,
  );
  return prisma.assignmentGroupAuthorization.update({
    where: { id: row.id },
    data: { status: authorize ? "authorized" : "declined", decidedAt: new Date() },
  });
}
export async function groupAuthStatus(groupId: string, submitterUserId: string) {
  const g = await membersOf(groupId);
  const auths = await prisma.assignmentGroupAuthorization.findMany({
    where: { groupId, submitterUserId },
  });
  return groupAuthState(
    g.members.map((m) => m.studentUserId),
    auths,
    submitterUserId,
  );
}
/** Gate for the hand-in path: null when the submitter may hand in for the group (or the work is individual). */
export async function groupHandInBlock(
  assignmentId: string,
  userId: string,
): Promise<string | null> {
  const m = await prisma.assignmentGroupMember.findUnique({
    where: { assignmentId_studentUserId: { assignmentId, studentUserId: userId } },
    select: { groupId: true },
  });
  if (!m) return null;
  const st = await groupAuthStatus(m.groupId, userId);
  return st.needed === 0 ? null : groupAuthBlock(st);
}
export const pendingForMe = (memberUserId: string) =>
  prisma.assignmentGroupAuthorization.findMany({
    where: { memberUserId, status: "pending" },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
