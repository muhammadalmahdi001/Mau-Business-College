// A44 COL026 — group contribution records: members log what they did (posts, documents, tasks, meetings), the service weights them into shares, flags likely free-riders and proposes individual marks from a group mark.
import { prisma } from "./prisma.js";
import { contributionShares, freeRiders, sharedMark, CONTRIB_WEIGHTS } from "./a44-col-rules.js";
import {
  fail,
  audit,
  mustWriteGroup,
  mustBeInGroup,
  teachesCourse,
  namesOf,
  type Actor,
} from "./a44-kit.js";

export async function record(
  actor: Actor,
  groupId: string,
  input: { kind: string; units?: number; note?: string; refId?: string },
) {
  const { member } = await mustWriteGroup(actor, groupId);
  if (!member) fail(403, "Only members log contributions.");
  if (!(input.kind in CONTRIB_WEIGHTS))
    fail(400, `Choose one of: ${Object.keys(CONTRIB_WEIGHTS).join(", ")}.`);
  const units = input.units ?? 1;
  if (!Number.isInteger(units) || units < 1 || units > 20)
    fail(400, "Units must be a whole number from 1 to 20.");
  const c = await prisma.a44Contribution.create({
    data: {
      groupId,
      userId: actor.id,
      kind: input.kind,
      units,
      note: input.note?.slice(0, 300) ?? null,
      refId: input.refId ?? null,
    },
  });
  return c;
}
/** For other services: logs automatically when a member posts, edits a document or finishes a task. */
export async function auto(groupId: string, userId: string, kind: string, refId?: string) {
  if (!(kind in CONTRIB_WEIGHTS)) return;
  await prisma.a44Contribution.create({
    data: { groupId, userId, kind, units: 1, refId: refId ?? null },
  });
}
async function sharesOf(groupId: string) {
  const members = (
    await prisma.a44GroupMember.findMany({
      where: { groupId, status: "active" },
      select: { userId: true },
    })
  ).map((m) => m.userId);
  const rows = await prisma.a44Contribution.findMany({
    where: { groupId },
    select: { userId: true, kind: true, units: true },
    take: 10_000,
  });
  return contributionShares(rows, members);
}
export async function summary(actor: Actor, groupId: string) {
  const { staff } = await mustBeInGroup(actor, groupId);
  const s = await sharesOf(groupId);
  const names = await namesOf(s.map((x) => x.userId));
  const view = s.map((x) => ({ ...x, name: names.get(x.userId) ?? "Member" }));
  return {
    groupId,
    members: view,
    freeRiders: staff ? freeRiders(s) : undefined,
    mine: s.find((x) => x.userId === actor.id) ?? null,
  };
}
export async function marks(
  actor: Actor,
  groupId: string,
  groupMark: number,
  mode: "equal" | "weighted",
) {
  const g = await prisma.a44Group.findUnique({ where: { id: groupId } });
  if (!g) return fail(404, "Group not found.");
  if (!(await teachesCourse(actor, g.courseId))) fail(403, "Only trainers propose marks.");
  if (groupMark < 0 || groupMark > 100) fail(400, "Group mark is 0 to 100.");
  const m = sharedMark(groupMark, await sharesOf(groupId), mode);
  await audit(actor.id, "col.group.marks", "A44Group", groupId, { groupMark, mode });
  return { groupMark, mode, marks: m };
}
export async function log(actor: Actor, groupId: string, limit = 100) {
  await mustBeInGroup(actor, groupId);
  const rows = await prisma.a44Contribution.findMany({
    where: { groupId },
    orderBy: { at: "desc" },
    take: Math.min(limit, 500),
  });
  const names = await namesOf(rows.map((r) => r.userId));
  return rows.map((r) => ({ ...r, name: names.get(r.userId) ?? "Member" }));
}
