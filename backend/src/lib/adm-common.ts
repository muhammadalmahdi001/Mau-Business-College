// B2 applicant journey — shared helpers for the adm-* services.
import { prisma } from "./prisma.js";
import { channelsFor, DEFAULT_PREFS, type Prefs, type Topic } from "./comm-preference-rules.js";

export type Actor = { id: string; role: string };
export const ADM_STAFF_ROLES = [
  "ADMISSIONS_OFFICER",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const ADM_OVERRIDE_ROLES = ["REGISTRAR", "PRINCIPAL", "SUPER_ADMIN"] as const;
export const COLLEGE_NAME = "MAU Business College";

export function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

export async function userEmail(userId: string): Promise<string> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!u) fail(401, "Your account was not found.");
  return u.email;
}

/** All applications that belong to this signed-in applicant (matched on e-mail, case-insensitively). */
export async function myApplications(userId: string) {
  const email = await userEmail(userId);
  return prisma.application.findMany({
    where: { email: { equals: email, mode: "insensitive" } },
    include: { programme: { select: { id: true, name: true, qualificationLevel: true } } },
    orderBy: { createdAt: "desc" },
  });
}

/** Loads an application and proves the caller owns it. Staff use `staffApplication` instead. */
export async function ownedApplication(userId: string, applicationId: string) {
  const email = await userEmail(userId);
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { programme: true },
  });
  if (!app || app.email.toLowerCase() !== email.toLowerCase()) fail(404, "Application not found.");
  return app;
}

export async function staffApplication(applicationId: string) {
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { programme: true },
  });
  if (!app) fail(404, "Application not found.");
  return app;
}

export async function applicantUserId(email: string): Promise<string | null> {
  const u = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true },
  });
  return u?.id ?? null;
}

export async function logEvent(
  applicationId: string,
  kind: string,
  title: string,
  opts: { detail?: string; actor?: Actor; visible?: boolean } = {},
) {
  await prisma.admApplicationEvent.create({
    data: {
      applicationId,
      kind,
      title,
      detail: opts.detail ?? null,
      actorId: opts.actor?.id ?? null,
      actorRole: opts.actor?.role ?? null,
      visibleToApplicant: opts.visible ?? true,
    },
  });
}

export async function prefsFor(userId: string | null): Promise<Prefs> {
  if (!userId) return DEFAULT_PREFS;
  const p = await prisma.admCommPreference.findUnique({ where: { userId } });
  return p
    ? {
        emailEnabled: p.emailEnabled,
        smsEnabled: p.smsEnabled,
        statusUpdates: p.statusUpdates,
        offers: p.offers,
        reminders: p.reminders,
      }
    : DEFAULT_PREFS;
}

/**
 * Sends one message to an applicant honouring their contact preferences. The message is always stored in the portal inbox;
 * e-mail is queued as a Notification row (the existing delivery job sends it). Returns the channels used.
 */
export async function messageApplicant(
  app: { id: string; email: string; phone: string },
  topic: Topic,
  subject: string,
  body: string,
  opts: { templateKey?: string; sentById?: string; direction?: "outbound" | "system" } = {},
): Promise<string[]> {
  const uid = await applicantUserId(app.email);
  const prefs = await prefsFor(uid);
  const channels = channelsFor(prefs, topic, !!app.email, !!app.phone);
  await prisma.admMessage.create({
    data: {
      applicationId: app.id,
      direction: opts.direction ?? "outbound",
      channel: "portal",
      subject,
      body,
      templateKey: opts.templateKey ?? null,
      sentById: opts.sentById ?? null,
      deliveredVia: channels.join(","),
    },
  });
  if (uid) {
    await prisma.notification
      .create({
        data: {
          userId: uid,
          channel: channels.includes("email") ? "email" : "in_app",
          title: subject,
          body,
          sentAt: new Date(),
        },
      })
      .catch(() => null);
  }
  return channels;
}

export async function audit(
  actor: Actor,
  action: string,
  entityId: string,
  metadata: Record<string, unknown>,
) {
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: `B2_ADM_${action}`,
        entityType: "Application",
        entityId,
        metadata: metadata as never,
      },
    })
    .catch(() => null);
}

export async function staffNames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const out = new Map<string, string>();
  if (!unique.length) return out;
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, email: true, staff: { select: { fullName: true } } },
  });
  for (const u of users) out.set(u.id, u.staff?.fullName ?? u.email);
  return out;
}

export async function isClosed(applicationId: string): Promise<string | null> {
  const c = await prisma.admClosure.findUnique({
    where: { applicationId },
    select: { kind: true },
  });
  return c?.kind ?? null;
}

/** B3: tell everyone who holds one of these roles (in the portal). */
export async function notifyStaff(roles: string[], title: string, body: string): Promise<number> {
  const users = await prisma.user.findMany({
    where: { role: { in: roles as never[] }, isActive: true },
    select: { id: true },
    take: 100,
  });
  let sent = 0;
  for (const u of users) {
    const ok = await prisma.notification
      .create({ data: { userId: u.id, channel: "in_app", title, body, sentAt: new Date() } })
      .then(() => true)
      .catch(() => false);
    if (ok) sent += 1;
  }
  return sent;
}
