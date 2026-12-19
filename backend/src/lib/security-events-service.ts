// A31 IAM023/024/025/038 — records sign-in and credential events, flags suspicious sign-ins, lets admins revoke sessions.
import { prisma } from "./prisma.js";
import { invalidateAccountState } from "../middleware/session-guard.js";
import {
  assessLogin,
  canRevoke,
  deviceId,
  deviceLabel,
  deviceList,
  maskIp,
  passwordAgeDays,
  passwordHistory,
  type SecEvent,
} from "./security-events-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
const toEvent = (r: {
  kind: string;
  createdAt: Date;
  ip: string | null;
  deviceId: string | null;
  deviceLabel: string | null;
}): SecEvent => ({
  kind: r.kind,
  at: r.createdAt,
  ip: r.ip,
  deviceId: r.deviceId,
  deviceLabel: r.deviceLabel,
});

/** Never throws: a logging problem must not stop someone signing in. */
export async function recordLogin(
  userId: string,
  ok: boolean,
  ip: string | null | undefined,
  userAgent: string | null | undefined,
) {
  try {
    const now = new Date();
    const dev = deviceId(userAgent, userId);
    let flags: string[] = [];
    if (ok) {
      const history = await prisma.securityEvent.findMany({
        where: { userId, createdAt: { gte: new Date(now.getTime() - 90 * 86_400_000) } },
        orderBy: { createdAt: "desc" },
        take: 200,
      });
      flags = assessLogin(history.map(toEvent), { at: now, ip: ip ?? null, deviceId: dev }).map(
        (f) => f.code,
      );
    }
    await prisma.securityEvent.create({
      data: {
        userId,
        kind: ok ? "login_success" : "login_failed",
        ip: ip ?? null,
        deviceId: dev,
        deviceLabel: deviceLabel(userAgent),
        flags,
      },
    });
  } catch {
    /* logging must never block sign-in */
  }
}

export async function recordCredentialEvent(
  userId: string,
  kind: "password_changed" | "password_reset" | "sessions_revoked",
  ip?: string | null,
  actorId?: string | null,
) {
  try {
    await prisma.securityEvent.create({
      data: { userId, kind, ip: ip ?? null, actorId: actorId ?? null },
    });
  } catch {
    /* best effort */
  }
}

export async function myActivity(userId: string, now = new Date()) {
  const rows = await prisma.securityEvent.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const ev = rows.map(toEvent);
  const pw = passwordHistory(ev);
  return {
    devices: deviceList(ev),
    recent: rows
      .filter((r) => r.kind !== "login_failed" || true)
      .slice(0, 25)
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        at: r.createdAt,
        ip: maskIp(r.ip),
        device: r.deviceLabel,
        flags: r.flags,
      })),
    passwordChanges: pw.changes,
    passwordAgeDays: passwordAgeDays(pw.lastChangedAt, now),
  };
}

export async function suspiciousFeed(days = 14) {
  const rows = await prisma.securityEvent.findMany({
    where: {
      kind: "login_success",
      NOT: { flags: { isEmpty: true } },
      createdAt: { gte: new Date(Date.now() - Math.max(1, Math.min(days, 90)) * 86_400_000) },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(rows.map((r) => r.userId))] } },
    select: { id: true, email: true, role: true },
  });
  const m = new Map(users.map((u) => [u.id, u]));
  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    email: m.get(r.userId)?.email ?? "",
    role: m.get(r.userId)?.role ?? "",
    at: r.createdAt,
    ip: maskIp(r.ip),
    device: r.deviceLabel,
    flags: r.flags,
  }));
}

export async function userActivityForAdmin(targetId: string) {
  const u = await prisma.user.findUnique({ where: { id: targetId }, select: { id: true } });
  if (!u) fail(404, "User not found.");
  return myActivity(targetId);
}

export async function revokeSessions(actor: { id: string; role: string }, targetId: string) {
  const t = await prisma.user.findUnique({
    where: { id: targetId },
    select: { id: true, role: true },
  });
  if (!t) fail(404, "User not found.");
  const no = canRevoke(actor.role, actor.id, targetId, t!.role);
  if (no) fail(403, no);
  await prisma.$transaction([
    prisma.user.update({ where: { id: targetId }, data: { sessionsValidFrom: new Date() } }),
    prisma.auditLog.create({
      data: {
        userId: actor.id,
        action: "ADMIN_REVOKED_SESSIONS",
        entityType: "User",
        entityId: targetId,
      },
    }),
    prisma.securityEvent.create({
      data: { userId: targetId, kind: "sessions_revoked", actorId: actor.id },
    }),
  ]);
  invalidateAccountState(targetId);
  return { ok: true };
}
