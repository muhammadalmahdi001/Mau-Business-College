// A36 IAM039 — login notifications. Each person chooses what to hear about: a sign-in from a new device or network (default on), every sign-in (off), repeated failed attempts (on). After the old login route records the event, this service reads its flags and sends one security notification through e-mail and in-app.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { deliver } from "./delivery-core.js";
import { failedNoticeWanted, loginNoticeText, loginNoticeWanted } from "./a36-iam-rules.js";
const DEF = { onNewDevice: true, onEveryLogin: false, onFailedAttempts: true };
export async function getSettings(userId: string) {
  const r = await prisma.loginNotificationSetting.findUnique({ where: { userId } });
  return {
    ...DEF,
    ...(r
      ? {
          onNewDevice: r.onNewDevice,
          onEveryLogin: r.onEveryLogin,
          onFailedAttempts: r.onFailedAttempts,
        }
      : {}),
  };
}
export async function saveSettings(userId: string, s: Partial<typeof DEF>) {
  const cur = await getSettings(userId);
  const v = { ...cur, ...s };
  await prisma.loginNotificationSetting.upsert({
    where: { userId },
    create: { userId, ...v },
    update: { ...v, updatedAt: new Date() },
  });
  return v;
}
/** Called by the login route after recordLogin(ok=true). Never throws. */
export async function noticeAfterLogin(userId: string, now = new Date()) {
  try {
    const ev = await prisma.securityEvent.findFirst({
      where: { userId, kind: "login_success" },
      orderBy: { createdAt: "desc" },
    });
    if (!ev) return { sent: false };
    const s = await getSettings(userId);
    if (!loginNoticeWanted(s, ev.flags)) return { sent: false };
    await deliver({
      userId,
      title: "New sign-in to your account",
      body: loginNoticeText(ev.flags, ev.ip, ev.deviceLabel, now),
      category: "security",
      priority: "urgent",
      channels: ["email", "in_app"],
      dedupeWindowMin: 5,
    });
    return { sent: true };
  } catch {
    return { sent: false };
  }
}
/** Called after a failed attempt; tells the owner when there have been three or more in the last hour (one notice per hour). */
export async function noticeAfterFailure(userId: string, now = new Date()) {
  try {
    const n = await prisma.securityEvent.count({
      where: {
        userId,
        kind: "login_failed",
        createdAt: { gt: new Date(now.getTime() - 3_600_000) },
      },
    });
    const s = await getSettings(userId);
    if (!failedNoticeWanted(s, n)) return { sent: false };
    await deliver({
      userId,
      title: "Failed sign-in attempts",
      body: `There have been ${n} failed sign-in attempts on your account in the last hour. If this wasn't you, change your password.`,
      category: "security",
      priority: "urgent",
      channels: ["email", "in_app"],
      dedupeWindowMin: 60,
    });
    return { sent: true };
  } catch {
    return { sent: false };
  }
}
export async function sendTest(userId: string) {
  const r = await deliver({
    userId,
    title: "Test sign-in notice",
    body: loginNoticeText(["new_device"], null, "this device", new Date()),
    category: "security",
    channels: ["email", "in_app"],
  }).catch(() => null);
  return r ? { sent: true } : fail(502, "Couldn't send the test.");
}
