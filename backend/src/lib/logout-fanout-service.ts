// A37 IAM029 — secure logout across integrated applications. Administrators register each integrated app's sign-out endpoint (https, public, shared secret kept in an environment
// variable). When a user signs out or all their sessions are ended, one signed notice per active target is queued and delivered with retries (exponential back-off, 5 tries).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import {
  LOGOUT_MAX_ATTEMPTS,
  logoutPayload,
  logoutRetryDelayMs,
  logoutTargetProblem,
  signLogout,
} from "./a37-iam-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function addTarget(
  actor: { id: string; role: string },
  t: { name: string; url: string; secretEnv: string },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = logoutTargetProblem(t);
  if (bad) return fail(400, bad);
  const row = await prisma.logoutTarget
    .create({ data: { ...t, name: t.name.trim(), createdById: actor.id } })
    .catch(() => fail(409, "An application with this name is already registered."));
  await audit(actor.id, "LOGOUT_TARGET_ADDED", "LogoutTarget", row.id, { name: t.name });
  return row;
}
export const setActive = async (
  actor: { id: string; role: string },
  id: string,
  active: boolean,
) =>
  ADMINS.includes(actor.role)
    ? prisma.logoutTarget.update({ where: { id }, data: { active } })
    : fail(403, "Not allowed.");
export const targets = async (actor: { role: string }) =>
  ADMINS.includes(actor.role)
    ? prisma.logoutTarget.findMany({ orderBy: { name: "asc" }, take: 100 })
    : fail(403, "Not allowed.");
/** Queue one notice per active target. Called when a session ends. Never throws: sign-out must not fail because an app is down. */
export async function enqueue(userId: string, sid: string | null, now = new Date()) {
  try {
    const ts = await prisma.logoutTarget.findMany({
      where: { active: true },
      select: { id: true },
    });
    if (!ts.length) return 0;
    const payload = logoutPayload(userId, sid, now);
    await prisma.logoutDelivery.createMany({
      data: ts.map((t) => ({ targetId: t.id, userId, payload, nextAttemptAt: now })),
    });
    return ts.length;
  } catch {
    return 0;
  }
}
export async function deliverDue(now = new Date(), send: typeof fetch = fetch) {
  const due = await prisma.logoutDelivery.findMany({
    where: { status: "pending", nextAttemptAt: { lte: now } },
    take: 50,
  });
  let ok = 0,
    failed = 0;
  for (const d of due) {
    const t = await prisma.logoutTarget.findUnique({ where: { id: d.targetId } });
    const secret = t ? process.env[t.secretEnv] : undefined;
    try {
      if (!t || !t.active) throw new Error("target removed");
      if (!secret) throw new Error(`${t.secretEnv} is not set`);
      const r = await send(t.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-signature": signLogout(d.payload, secret),
        },
        body: d.payload,
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await prisma.logoutDelivery.update({
        where: { id: d.id },
        data: { status: "delivered", attempts: d.attempts + 1 },
      });
      await prisma.logoutTarget.update({
        where: { id: t.id },
        data: { lastStatus: "ok", lastAt: now },
      });
      ok++;
    } catch (e) {
      const attempts = d.attempts + 1,
        dead = attempts >= LOGOUT_MAX_ATTEMPTS;
      await prisma.logoutDelivery.update({
        where: { id: d.id },
        data: {
          attempts,
          status: dead ? "failed" : "pending",
          nextAttemptAt: new Date(now.getTime() + logoutRetryDelayMs(attempts)),
          lastError: (e as Error).message.slice(0, 200),
        },
      });
      if (t)
        await prisma.logoutTarget.update({
          where: { id: t.id },
          data: { lastStatus: `error: ${(e as Error).message.slice(0, 80)}`, lastAt: now },
        });
      failed++;
    }
  }
  return { ok, failed };
}
export const status = async (actor: { role: string }) =>
  ADMINS.includes(actor.role)
    ? {
        pending: await prisma.logoutDelivery.count({ where: { status: "pending" } }),
        failed: await prisma.logoutDelivery.count({ where: { status: "failed" } }),
        delivered: await prisma.logoutDelivery.count({ where: { status: "delivered" } }),
      }
    : fail(403, "Not allowed.");
let timer: NodeJS.Timeout | null = null;
export const startLogoutFanout = () => {
  if (timer) return;
  timer = setInterval(() => void deliverDue().catch(() => undefined), 60_000);
  timer.unref();
};
export const stopLogoutFanout = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
