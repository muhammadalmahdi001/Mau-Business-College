// A44 COL035 — group workspace archival: finished groups are archived read-only with a manifest of what they held; open tasks block archiving unless forced, and a trainer can restore a group.
import { prisma } from "./prisma.js";
import { archiveDecision, archiveManifest } from "./a44-col-rules.js";
import {
  fail,
  audit,
  notify,
  groupCtx,
  teachesCourse,
  mustTeachCourse,
  type Actor,
} from "./a44-kit.js";

export async function archive(actor: Actor, groupId: string, reason: string, force = false) {
  const g = await groupCtx(groupId);
  if (!(await teachesCourse(actor, g.courseId))) fail(403, "Only trainers archive groups.");
  if (reason.trim().length < 5) fail(400, "Give a reason for archiving.");
  const open = await prisma.a44WorkItem.count({
    where: { groupId, kind: "task", status: { not: "done" } },
  });
  const d = archiveDecision(g, actor.role, open, force);
  if (!d.ok) fail(409, d.reason ?? "Can't archive.");
  const counts = {
    members: await prisma.a44GroupMember.count({ where: { groupId } }),
    posts: await prisma.a44GroupPost.count({ where: { groupId } }),
    items: await prisma.a44WorkItem.count({ where: { groupId } }),
    ideas: await prisma.a44Idea.count({ where: { groupId } }),
    contributions: await prisma.a44Contribution.count({ where: { groupId } }),
  };
  const created = (await prisma.a44Group.findUnique({
    where: { id: groupId },
    select: { createdAt: true },
  }))!.createdAt;
  await prisma.a44Group.update({
    where: { id: groupId },
    data: { status: "archived", archivedAt: new Date(), archiveReason: reason },
  });
  const members = await prisma.a44GroupMember.findMany({
    where: { groupId, status: "active" },
    select: { userId: true },
  });
  for (const m of members)
    await notify(
      m.userId,
      `${g.name} was archived`,
      "The group is now read-only. You can still read everything.",
    );
  await audit(actor.id, "col.group.archive", "A44Group", groupId, { reason, force });
  return {
    archived: true,
    warnings: d.warnings,
    manifest: archiveManifest({ name: g.name, kind: g.kind, createdAt: created }, counts),
  };
}
export async function restore(actor: Actor, groupId: string) {
  const g = await groupCtx(groupId);
  if (!(await teachesCourse(actor, g.courseId))) fail(403, "Only trainers restore groups.");
  if (g.status !== "archived") fail(409, "This group is not archived.");
  await prisma.a44Group.update({
    where: { id: groupId },
    data: { status: "open", archivedAt: null, archiveReason: null },
  });
  await audit(actor.id, "col.group.restore", "A44Group", groupId, {});
  return { restored: true };
}
export async function archived(actor: Actor, courseId: string) {
  await mustTeachCourse(actor, courseId);
  return prisma.a44Group.findMany({
    where: { courseId, status: "archived" },
    orderBy: { archivedAt: "desc" },
    take: 200,
    select: { id: true, name: true, kind: true, archivedAt: true, archiveReason: true },
  });
}
/** Scheduled job: archives study and brainstorm groups with no activity for the given number of days. */
export async function sweepIdle(days = 90, now = new Date()) {
  const cutoff = new Date(now.getTime() - days * 86_400_000);
  const gs = await prisma.a44Group.findMany({
    where: { status: "open", kind: { in: ["study", "brainstorm"] }, createdAt: { lt: cutoff } },
    take: 500,
  });
  let n = 0;
  for (const g of gs) {
    const recent =
      (await prisma.a44GroupPost.count({ where: { groupId: g.id, postedAt: { gt: cutoff } } })) +
      (await prisma.a44Contribution.count({ where: { groupId: g.id, at: { gt: cutoff } } }));
    if (!recent) {
      await prisma.a44Group.update({
        where: { id: g.id },
        data: {
          status: "archived",
          archivedAt: now,
          archiveReason: `No activity for ${days} days.`,
        },
      });
      n++;
    }
  }
  return { checked: gs.length, archived: n };
}
