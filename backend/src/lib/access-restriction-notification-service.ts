// A35 COM019 — access-restriction notifications: the account owner is told, in-app and by email, when their sign-in is locked after failed attempts, when the account is deactivated or reactivated, or when sessions are signed out everywhere — with what to do next. Security notices ignore muted categories; a lock notice goes out at most once every six hours so an attacker can't use it to spam the owner.
import { prisma } from "./prisma.js";
import { eventNotice } from "./a35-com-rules.js";
import { deliver } from "./delivery-core.js";

export type AccessEvent =
  | "locked"
  | "deactivated"
  | "reactivated"
  | "signed_out_everywhere"
  | "mfa_reset";
const COPY: Record<
  AccessEvent,
  { title: string; detail: string; urgent: boolean; windowH: number }
> = {
  locked: {
    title: "Sign-in temporarily locked",
    detail:
      "Too many failed sign-in attempts. Wait for the lock to end or reset your password. If this wasn't you, change your password after signing in.",
    urgent: true,
    windowH: 6,
  },
  deactivated: {
    title: "Account deactivated",
    detail:
      "Your account has been deactivated. Contact the registrar's office if you think this is a mistake.",
    urgent: true,
    windowH: 1,
  },
  reactivated: {
    title: "Account reactivated",
    detail: "Your account is active again. You can sign in.",
    urgent: false,
    windowH: 1,
  },
  signed_out_everywhere: {
    title: "Signed out on all devices",
    detail:
      "All your sessions were ended. Sign in again; if you didn't ask for this, change your password.",
    urgent: true,
    windowH: 1,
  },
  mfa_reset: {
    title: "Two-step sign-in was reset",
    detail:
      "Your two-step verification was reset by an administrator. Set it up again at your next sign-in.",
    urgent: true,
    windowH: 1,
  },
};
export async function notifyAccessRestricted(userId: string, event: AccessEvent) {
  const c = COPY[event];
  const lang =
    (
      await prisma.studentPreference.findFirst({
        where: { studentUserId: userId },
        select: { language: true },
      })
    )?.language ?? "en";
  const n =
    lang === "en"
      ? { title: c.title, body: c.detail }
      : eventNotice("access", lang, { title: c.title, detail: c.detail });
  const r = await deliver({
    userId,
    title: n.title,
    body: n.body,
    category: "security",
    priority: c.urgent ? "urgent" : "normal",
    channels: event === "deactivated" ? ["email"] : ["in_app", "email"],
    allowInactive: event === "deactivated",
    ref: `access:${event}`,
    dedupeWindowMin: c.windowH * 60,
  }).catch(() => []);
  return r.some((x) => x.status === "sent" || x.status === "deferred");
}
/** For the sign-in route: only a real, active account with that email is notified, and nothing is revealed to the caller. */
export async function notifyLockedByEmail(email: string) {
  const u = await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" }, isActive: true },
    select: { id: true },
  });
  if (u) void notifyAccessRestricted(u.id, "locked");
}
