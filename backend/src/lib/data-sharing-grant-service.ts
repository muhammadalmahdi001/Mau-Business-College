// A38 PRV008 — authorised data sharing. A learner grants a named recipient (employer, guardian, sponsor…) access to chosen categories for a fixed period; the grant lapses by itself and can be revoked at
// any time. Staff code asks `allowed(subject, recipient, category)` before releasing anything. Employer and guardian grants need the matching privacy setting (PRV007) to be on.
import { prisma } from "./prisma.js";
import { audit, fail, notify } from "./a35-kit.js";
import { grantActive, grantAllows, grantProblem, DAY } from "./a38-prv-rules.js";
import { mine as settings } from "./student-privacy-setting-service.js";
export async function grant(
  userId: string,
  g: {
    recipientType: string;
    recipientRef: string;
    categories: string[];
    purpose: string;
    days: number;
  },
  now = new Date(),
) {
  const bad = grantProblem(g);
  if (bad) return fail(400, bad);
  const s = await settings(userId);
  if (g.recipientType === "employer" && !s.shareWithEmployers)
    return fail(409, 'Turn on "share my results with employers" in your privacy settings first.');
  if (g.recipientType === "guardian" && !s.shareWithGuardian)
    return fail(409, "Turn on guardian sharing in your privacy settings first.");
  if (
    (await prisma.dataSharingGrant.count({
      where: { subjectUserId: userId, status: "active", expiresAt: { gt: now } },
    })) >= 20
  )
    return fail(409, "You have 20 active permissions; revoke one first.");
  const row = await prisma.dataSharingGrant.create({
    data: {
      subjectUserId: userId,
      recipientType: g.recipientType,
      recipientRef: g.recipientRef.trim(),
      categories: g.categories as never,
      purpose: g.purpose.trim(),
      expiresAt: new Date(now.getTime() + g.days * DAY),
    },
  });
  await audit(userId, "PRIVACY_SHARING_GRANTED", "DataSharingGrant", row.id, {
    to: g.recipientRef,
    categories: g.categories,
  });
  return row;
}
export async function revoke(userId: string, id: string, now = new Date()) {
  const r = await prisma.dataSharingGrant.updateMany({
    where: { id, subjectUserId: userId, status: "active" },
    data: { status: "revoked", revokedAt: now },
  });
  if (!r.count) return fail(404, "No active permission with that id.");
  await audit(userId, "PRIVACY_SHARING_REVOKED", "DataSharingGrant", id);
  return { revoked: id };
}
export const mine = async (userId: string, now = new Date()) =>
  (
    await prisma.dataSharingGrant.findMany({
      where: { subjectUserId: userId },
      orderBy: { grantedAt: "desc" },
      take: 100,
    })
  ).map((g) => ({ ...g, active: grantActive(g, now) }));
export async function allowed(
  subjectUserId: string,
  recipientRef: string,
  category: string,
  now = new Date(),
) {
  const gs = await prisma.dataSharingGrant.findMany({
    where: { subjectUserId, status: "active", expiresAt: { gt: now } },
    take: 50,
  });
  return gs.some(
    (g) =>
      grantActive(g, now) &&
      grantAllows(
        { recipientRef: g.recipientRef, categories: g.categories as string[] },
        recipientRef,
        category,
      ),
  );
}
export async function expireSweep(now = new Date()) {
  const r = await prisma.dataSharingGrant.updateMany({
    where: { status: "active", expiresAt: { lte: now } },
    data: { status: "expired" },
  });
  return { expired: r.count };
}
export async function remindExpiring(now = new Date()) {
  const soon = await prisma.dataSharingGrant.findMany({
    where: { status: "active", expiresAt: { gt: now, lt: new Date(now.getTime() + 7 * DAY) } },
    take: 200,
  });
  for (const g of soon)
    await notify(
      g.subjectUserId,
      "A sharing permission ends soon",
      `Your permission for ${g.recipientRef} ends on ${g.expiresAt.toISOString().slice(0, 10)}.`,
    );
  return { reminded: soon.length };
}
