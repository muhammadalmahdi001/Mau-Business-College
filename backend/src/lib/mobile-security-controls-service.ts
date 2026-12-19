// A44 MOB025 — mobile security controls: each phone or browser registers with integrity flags (root, jailbreak, emulator, debugger, tampering); the service scores the risk, allows, restricts or blocks, lets users sign a device out, and enforces a lock timeout.
import { prisma } from "./prisma.js";
import {
  evaluateDevice,
  deviceIdOk,
  lockTimeoutOk,
  newSalt,
  FLAGS,
  LOCK_TIMEOUT,
} from "./a44-mob-rules.js";
import { fail, audit, notify, j, mustBeAdmin, asArray, type Actor } from "./a44-kit.js";

export async function register(
  actor: Actor,
  d: {
    deviceId: string;
    platform: string;
    appVersion?: string;
    flags?: string[];
    osMajor?: number;
  },
) {
  if (!deviceIdOk(d.deviceId)) fail(400, "Device id must be 8 to 80 letters, digits or . _ : -");
  if (!["android", "ios", "web"].includes(d.platform))
    fail(400, "Platform must be android, ios or web.");
  const flags = (d.flags ?? []).filter((f) => f in FLAGS);
  const had = await prisma.a44MobileDevice.findUnique({
    where: { userId_deviceId: { userId: actor.id, deviceId: d.deviceId } },
  });
  if (had?.revokedAt)
    fail(
      403,
      "This device was signed out. Ask an administrator or sign in again from the app to register a new session.",
    );
  const row = await prisma.a44MobileDevice.upsert({
    where: { userId_deviceId: { userId: actor.id, deviceId: d.deviceId } },
    update: {
      platform: d.platform,
      appVersion: d.appVersion ?? null,
      integrityFlags: j(flags),
      lastSeenAt: new Date(),
    },
    create: {
      userId: actor.id,
      deviceId: d.deviceId,
      platform: d.platform,
      appVersion: d.appVersion ?? null,
      integrityFlags: j(flags),
      kdfSalt: newSalt(),
      trusted: false,
    },
  });
  const v = evaluateDevice({
    platform: d.platform,
    flags,
    osMajor: d.osMajor,
    trusted: row.trusted,
    revoked: false,
    lastSeenAt: row.lastSeenAt,
  });
  if (!had)
    await notify(
      actor.id,
      "New device signed in",
      `A ${d.platform} device was registered on your account. If this wasn't you, sign it out from Security.`,
    );
  if (v.action === "block")
    await audit(actor.id, "mob.device.blocked", "A44MobileDevice", row.id, { risk: v.risk });
  return { id: row.id, ...v, lockTimeoutSec: row.lockTimeoutSec };
}
export async function status(actor: Actor, deviceId: string) {
  const d = await prisma.a44MobileDevice.findUnique({
    where: { userId_deviceId: { userId: actor.id, deviceId } },
  });
  if (!d) return fail(404, "Device not registered.");
  return {
    deviceId,
    ...evaluateDevice({
      platform: d.platform,
      flags: asArray<string>(d.integrityFlags),
      trusted: d.trusted,
      revoked: !!d.revokedAt,
      lastSeenAt: d.lastSeenAt,
    }),
    trusted: d.trusted,
  };
}
export async function mine(actor: Actor) {
  return (
    await prisma.a44MobileDevice.findMany({
      where: { userId: actor.id },
      orderBy: { lastSeenAt: "desc" },
      take: 20,
    })
  ).map((d) => ({
    deviceId: d.deviceId,
    platform: d.platform,
    appVersion: d.appVersion,
    trusted: d.trusted,
    revoked: !!d.revokedAt,
    lastSeenAt: d.lastSeenAt,
  }));
}
export async function trust(actor: Actor, deviceId: string, trusted: boolean) {
  const d = await prisma.a44MobileDevice.findUnique({
    where: { userId_deviceId: { userId: actor.id, deviceId } },
  });
  if (!d || d.revokedAt) return fail(404, "Device not found.");
  if (
    trusted &&
    asArray<string>(d.integrityFlags).some((f) => FLAGS[f as keyof typeof FLAGS]?.block)
  )
    fail(409, "A device with integrity problems can't be trusted.");
  await prisma.a44MobileDevice.update({ where: { id: d.id }, data: { trusted } });
  return { deviceId, trusted };
}
export async function setLockTimeout(actor: Actor, deviceId: string, seconds: number) {
  if (!lockTimeoutOk(seconds))
    fail(400, `Lock timeout must be ${LOCK_TIMEOUT.min} to ${LOCK_TIMEOUT.max} seconds.`);
  const d = await prisma.a44MobileDevice.findUnique({
    where: { userId_deviceId: { userId: actor.id, deviceId } },
  });
  if (!d) return fail(404, "Device not found.");
  await prisma.a44MobileDevice.update({ where: { id: d.id }, data: { lockTimeoutSec: seconds } });
  return { deviceId, lockTimeoutSec: seconds };
}
export async function signOutDevice(actor: Actor, deviceId: string, targetUserId?: string) {
  const uid =
    targetUserId && targetUserId !== actor.id ? (mustBeAdmin(actor), targetUserId) : actor.id;
  const d = await prisma.a44MobileDevice.findUnique({
    where: { userId_deviceId: { userId: uid, deviceId } },
  });
  if (!d) return fail(404, "Device not found.");
  await prisma.a44MobileDevice.update({
    where: { id: d.id },
    data: {
      revokedAt: new Date(),
      trusted: false,
      wipeRequestedAt: d.wipeRequestedAt ?? new Date(),
    },
  });
  await audit(actor.id, "mob.device.revoke", "A44MobileDevice", d.id, { by: actor.id, user: uid });
  return { revoked: true, wipeRequested: true };
}
