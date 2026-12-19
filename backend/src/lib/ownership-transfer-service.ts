// A38 GOV019 — record ownership transfer. When someone leaves or changes role, what they own passes to a named successor in one audited step: dataset ownership and stewardship (GOV002/003) and
// compliance requirement ownership (REG011). The successor must be active; the leaver cannot approve their own transfer; a leaver under a legal hold on their person is refused. The result lists what moved.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { isHeld } from "./record-legal-hold-service.js";
const ROLES = ["SUPER_ADMIN", "PRINCIPAL", "HR_OFFICER", "ICT_ADMIN"],
  CLASSES = ["data_ownership", "requirement_ownership"];
export async function preview(actor: { role: string }, fromUserId: string) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const [d, r] = await Promise.all([
    prisma.dataOwnership.count({ where: { userId: fromUserId, endedAt: null } }),
    prisma.requirementOwner.count({ where: { userId: fromUserId, endedAt: null } }),
  ]);
  return { data_ownership: d, requirement_ownership: r };
}
export async function transfer(
  actor: { id: string; role: string },
  fromUserId: string,
  toUserId: string,
  classes: string[],
  reason: string,
  now = new Date(),
) {
  if (!ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  if (fromUserId === toUserId) return fail(400, "Choose a different successor.");
  if (actor.id === fromUserId)
    return fail(403, "You cannot approve a transfer of your own records.");
  if (!classes.length || classes.some((c) => !CLASSES.includes(c)))
    return fail(400, `Classes: ${CLASSES.join(", ")}.`);
  if (reason.trim().length < 5) return fail(400, "State the reason (e.g. left the college).");
  const to = await prisma.user.findUnique({ where: { id: toUserId }, select: { isActive: true } });
  if (!to?.isActive) return fail(400, "The successor must have an active account.");
  if (await isHeld("user", fromUserId))
    return fail(409, "This person's records are under a legal hold.");
  const moved: Record<string, number> = {};
  if (classes.includes("data_ownership")) {
    const rows = await prisma.dataOwnership.findMany({
      where: { userId: fromUserId, endedAt: null },
      take: 1000,
    });
    let n = 0;
    for (const o of rows) {
      const clash = await prisma.dataOwnership.findFirst({
        where: { assetId: o.assetId, userId: toUserId, endedAt: null },
      });
      await prisma.dataOwnership.update({ where: { id: o.id }, data: { endedAt: now } });
      if (!clash) {
        await prisma.dataOwnership.create({
          data: {
            assetId: o.assetId,
            userId: toUserId,
            kind: o.kind,
            assignedById: actor.id,
            assignedAt: now,
          },
        });
        n++;
      }
    }
    moved.data_ownership = n;
  }
  if (classes.includes("requirement_ownership")) {
    const rows = await prisma.requirementOwner.findMany({
      where: { userId: fromUserId, endedAt: null },
      take: 2000,
    });
    let n = 0;
    for (const o of rows) {
      const clash = await prisma.requirementOwner.findFirst({
        where: { requirementId: o.requirementId, userId: toUserId, endedAt: null },
      });
      await prisma.requirementOwner.update({ where: { id: o.id }, data: { endedAt: now } });
      if (!clash) {
        await prisma.requirementOwner.create({
          data: {
            requirementId: o.requirementId,
            userId: toUserId,
            kind: o.kind,
            assignedById: actor.id,
            assignedAt: now,
          },
        });
        n++;
      }
    }
    moved.requirement_ownership = n;
  }
  const row = await prisma.ownershipTransfer.create({
    data: {
      fromUserId,
      toUserId,
      classes: classes as never,
      moved: moved as never,
      reason: reason.trim(),
      approvedById: actor.id,
    },
  });
  await notify(
    toUserId,
    "Records transferred to you",
    Object.entries(moved)
      .map(([k, v]) => `${k}: ${v}`)
      .join(", "),
  );
  await audit(actor.id, "OWNERSHIP_TRANSFER", "OwnershipTransfer", row.id, {
    fromUserId,
    toUserId,
    moved,
  });
  return { id: row.id, moved };
}
export const history = async (actor: { role: string }) =>
  ROLES.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.ownershipTransfer.findMany({ orderBy: { createdAt: "desc" }, take: 100 })
    : fail(403, "Not allowed.");
