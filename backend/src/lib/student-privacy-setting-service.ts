// A38 PRV007 — student privacy settings. A learner chooses: show me in the class directory, let my guardian see my progress, share my results with employers, allow usage analytics, allow marketing.
// Defaults are the protective ones (marketing and guardian/employer sharing are off). Changing the marketing choice writes a consent record; turning guardian or employer sharing off revokes the grants that depended on it.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
export const DEFAULTS = {
  showInDirectory: true,
  shareWithGuardian: false,
  shareWithEmployers: false,
  allowAnalytics: true,
  allowMarketing: false,
};
type S = typeof DEFAULTS;
const KEYS = Object.keys(DEFAULTS) as (keyof S)[];
export async function mine(userId: string): Promise<S> {
  const r = await prisma.studentPrivacySetting.findUnique({ where: { userId } });
  return r
    ? {
        showInDirectory: r.showInDirectory,
        shareWithGuardian: r.shareWithGuardian,
        shareWithEmployers: r.shareWithEmployers,
        allowAnalytics: r.allowAnalytics,
        allowMarketing: r.allowMarketing,
      }
    : { ...DEFAULTS };
}
export async function save(userId: string, change: Partial<S>) {
  const bad = Object.keys(change).find(
    (k) =>
      !KEYS.includes(k as keyof S) || typeof (change as Record<string, unknown>)[k] !== "boolean",
  );
  if (bad) return fail(400, `Unknown or invalid setting: ${bad}.`);
  const before = await mine(userId),
    next = { ...before, ...change };
  await prisma.studentPrivacySetting.upsert({
    where: { userId },
    create: { userId, ...next },
    update: { ...next, updatedAt: new Date() },
  });
  if (before.allowMarketing !== next.allowMarketing)
    await prisma.consentRecord.create({
      data: {
        userId,
        channel: "email",
        category: "marketing",
        granted: next.allowMarketing,
        source: "privacy_settings",
        recordedById: userId,
      },
    });
  const revoke: string[] = [];
  if (before.shareWithGuardian && !next.shareWithGuardian) revoke.push("guardian");
  if (before.shareWithEmployers && !next.shareWithEmployers) revoke.push("employer");
  if (revoke.length)
    await prisma.dataSharingGrant.updateMany({
      where: { subjectUserId: userId, recipientType: { in: revoke }, status: "active" },
      data: { status: "revoked", revokedAt: new Date() },
    });
  if (before.shareWithGuardian && !next.shareWithGuardian)
    await prisma.guardianLink.updateMany({
      where: { studentUserId: userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  return next;
}
export const effective = mine;
export async function mayShow(userId: string, key: keyof S) {
  return (await mine(userId))[key];
}
