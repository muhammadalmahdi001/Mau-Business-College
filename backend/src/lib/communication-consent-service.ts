// A35 COM035 — communication consent and preference management: a person grants or withdraws consent per channel (email, SMS, push) and category; every change is an append-only record (who, when, how), the latest record wins, withdrawal is final even for urgent messages, and the old in-app/email/SMS switches stay in step. Staff can record consent given on paper, with their name on it.
import { prisma } from "./prisma.js";
import { CATEGORIES, consentProblem, currentConsent, type Consent } from "./a35-com-rules.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
async function record(
  userId: string,
  channel: string,
  category: string,
  granted: boolean,
  source: string,
  recordedById: string | null,
) {
  const bad = consentProblem(channel, category);
  if (bad) fail(400, bad);
  const row = await prisma.consentRecord.create({
    data: { userId, channel, category, granted, source, recordedById },
  });
  if (category === "*" && (channel === "email" || channel === "sms"))
    await prisma.notificationPreference.upsert({
      where: { userId },
      create: { userId, [channel]: granted },
      update: { [channel]: granted },
    });
  await audit(
    recordedById ?? userId,
    granted ? "COMM_CONSENT_GRANTED" : "COMM_CONSENT_WITHDRAWN",
    "ConsentRecord",
    row.id,
    { userId, channel, category, source },
  );
  return row;
}
export const setMyConsent = (userId: string, channel: string, category: string, granted: boolean) =>
  record(userId, channel, category, granted, "self", null);
export async function recordOnBehalf(
  userId: string,
  channel: string,
  category: string,
  granted: boolean,
  actor: Actor,
) {
  if (!["REGISTRAR", "ADMISSIONS_OFFICER", "SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role))
    fail(403, "You can't record consent for someone else.");
  if (!(await prisma.user.count({ where: { id: userId } }))) fail(404, "User not found.");
  return record(userId, channel, category, granted, "staff_recorded", actor.id);
}
export async function myConsent(userId: string) {
  const recs = (await prisma.consentRecord.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 300,
  })) as Consent[];
  const pref = await prisma.notificationPreference.findUnique({ where: { userId } });
  return {
    current: currentConsent(recs),
    preferences: {
      inApp: pref?.inApp ?? true,
      email: pref?.email ?? true,
      sms: pref?.sms ?? false,
      mutedCategories: pref?.mutedCategories ?? [],
    },
    categories: CATEGORIES,
    note: "Withdrawing consent stops that channel even for urgent messages. In-app notices about your account security always reach you.",
  };
}
export const consentHistory = (userId: string, actor: Actor) => {
  if (
    userId !== actor.id &&
    !["REGISTRAR", "SUPER_ADMIN", "AUDITOR", "ICT_ADMIN"].includes(actor.role)
  )
    fail(403, "You can't see this history.");
  return prisma.consentRecord.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { channel: true, category: true, granted: true, source: true, createdAt: true },
  });
};
export async function setMutedCategories(userId: string, muted: string[]) {
  const bad = muted.find((c) => !(CATEGORIES as readonly string[]).includes(c));
  if (bad) fail(400, `Unknown category: ${bad}.`);
  const row = await prisma.notificationPreference.upsert({
    where: { userId },
    create: { userId, mutedCategories: muted },
    update: { mutedCategories: muted },
  });
  await audit(userId, "COMM_MUTED_CATEGORIES_SET", "NotificationPreference", row.id, { muted });
  return { mutedCategories: row.mutedCategories };
}
