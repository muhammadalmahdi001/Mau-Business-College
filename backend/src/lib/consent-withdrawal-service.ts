// A38 PRV017 — consent withdrawal handling. Withdrawing a consent is one action with real effects: a withdrawn ConsentRecord, and the matching switch-offs — marketing off in privacy settings, sharing
// permissions revoked and guardian access ended, analytics off, the AI assistant opted out. Every effect is listed back to the person and stored (ConsentWithdrawal). Registry staff can do it on a
// person's written request; the audit trail shows who.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { WITHDRAW_CATEGORIES, withdrawalEffects } from "./a38-prv-rules.js";
const STAFF = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL", "ICT_ADMIN"];
export async function withdraw(
  actor: { id: string; role: string },
  userId: string,
  category: string,
  now = new Date(),
) {
  if (actor.id !== userId && !STAFF.includes(actor.role))
    return fail(403, "You can only withdraw your own consent.");
  if (!WITHDRAW_CATEGORIES.includes(category))
    return fail(400, `Choose one of ${WITHDRAW_CATEGORIES.join(", ")}.`);
  const effects = withdrawalEffects(category),
    done: string[] = [];
  await prisma.consentRecord.create({
    data: {
      userId,
      channel: "*",
      category,
      granted: false,
      source: actor.id === userId ? "self" : "registry_on_request",
      recordedById: actor.id,
      createdAt: now,
    },
  });
  for (const e of effects) {
    if (e === "stop_marketing" || e === "clear_marketing_setting") {
      await prisma.studentPrivacySetting.upsert({
        where: { userId },
        create: { userId, allowMarketing: false },
        update: { allowMarketing: false, updatedAt: now },
      });
      await prisma.consentRecord.create({
        data: {
          userId,
          channel: "email",
          category: "marketing",
          granted: false,
          source: "withdrawal",
          recordedById: actor.id,
        },
      });
    } else if (e === "revoke_sharing_grants")
      await prisma.dataSharingGrant.updateMany({
        where: { subjectUserId: userId, status: "active" },
        data: { status: "revoked", revokedAt: now },
      });
    else if (e === "stop_guardian_sharing") {
      await prisma.studentPrivacySetting.upsert({
        where: { userId },
        create: { userId, shareWithGuardian: false },
        update: { shareWithGuardian: false, updatedAt: now },
      });
      await prisma.guardianLink.updateMany({
        where: { studentUserId: userId, revokedAt: null },
        data: { revokedAt: now },
      });
    } else if (e === "stop_analytics")
      await prisma.studentPrivacySetting.upsert({
        where: { userId },
        create: { userId, allowAnalytics: false },
        update: { allowAnalytics: false, updatedAt: now },
      });
    else if (e === "opt_out_ai")
      for (const f of await prisma.aiDisclosure.findMany({
        where: { optOutAllowed: true },
        select: { feature: true },
        take: 50,
      }))
        await prisma.aiOptOut.upsert({
          where: { userId_feature: { userId, feature: f.feature } },
          create: { userId, feature: f.feature },
          update: {},
        });
    done.push(e);
  }
  const row = await prisma.consentWithdrawal.create({
    data: { userId, channel: "*", category, effects: done as never, createdAt: now },
  });
  await audit(actor.id, "CONSENT_WITHDRAWN", "ConsentWithdrawal", row.id, {
    userId,
    category,
    effects: done,
  });
  return {
    id: row.id,
    category,
    effects: done,
    note: done.length
      ? "These choices are now off."
      : "Recorded. Nothing else depended on this consent.",
  };
}
export const history = async (actor: { id: string; role: string }, userId: string) =>
  actor.id !== userId && !STAFF.includes(actor.role)
    ? fail(403, "Not allowed.")
    : prisma.consentWithdrawal.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
