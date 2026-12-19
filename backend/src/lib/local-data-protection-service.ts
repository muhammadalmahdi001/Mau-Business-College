// A44 MOB026 — local-data protection: the server gives each device a random key-derivation salt and the cipher settings, lists what may and may not be stored on the phone, and runs the remote-wipe handshake (request, phone confirms, overdue wipes are flagged).
import { prisma } from "./prisma.js";
import {
  KDF,
  LOCAL_DATA_RULES,
  wipeState,
  wipeOverdue,
  storedItemProblems,
  saltOk,
  newSalt,
} from "./a44-mob-rules.js";
import { fail, audit, notify, mustBeAdmin, type Actor } from "./a44-kit.js";

export async function keyMaterial(actor: Actor, deviceId: string) {
  const d = await prisma.a44MobileDevice.findUnique({
    where: { userId_deviceId: { userId: actor.id, deviceId } },
  });
  if (!d) return fail(404, "Register the device first.");
  if (d.revokedAt) fail(403, "This device was signed out.");
  if (!saltOk(d.kdfSalt)) {
    const s = newSalt();
    await prisma.a44MobileDevice.update({ where: { id: d.id }, data: { kdfSalt: s } });
    return { kdf: KDF, salt: s, rules: LOCAL_DATA_RULES };
  }
  return { kdf: KDF, salt: d.kdfSalt, rules: LOCAL_DATA_RULES };
}
/** The phone reports what it stores; the server says what is wrong. */
export async function audit_(
  actor: Actor,
  deviceId: string,
  items: { name: string; encrypted: boolean; ageDays: number }[],
) {
  const d = await prisma.a44MobileDevice.findUnique({
    where: { userId_deviceId: { userId: actor.id, deviceId } },
  });
  if (!d) return fail(404, "Register the device first.");
  const problems = storedItemProblems(items.slice(0, 100));
  if (problems.length)
    await audit(actor.id, "mob.local_data.problem", "A44MobileDevice", d.id, {
      problems: problems.slice(0, 5),
    });
  return { compliant: problems.length === 0, problems };
}
export async function requestWipe(actor: Actor, deviceId: string, targetUserId?: string) {
  const uid =
    targetUserId && targetUserId !== actor.id ? (mustBeAdmin(actor), targetUserId) : actor.id;
  const d = await prisma.a44MobileDevice.findUnique({
    where: { userId_deviceId: { userId: uid, deviceId } },
  });
  if (!d) return fail(404, "Device not found.");
  if (d.wipeConfirmedAt && !d.wipeRequestedAt) fail(409, "Already wiped.");
  await prisma.a44MobileDevice.update({
    where: { id: d.id },
    data: { wipeRequestedAt: new Date(), wipeConfirmedAt: null },
  });
  await audit(actor.id, "mob.wipe.request", "A44MobileDevice", d.id, { user: uid });
  await notify(
    uid,
    "Remote wipe requested",
    "Downloaded content on one of your devices will be erased the next time it connects.",
  );
  return { state: "requested" as const };
}
/** The phone asks on every start-up: if the answer is wipe, it erases everything local and then confirms. */
export async function wipeCheck(actor: Actor, deviceId: string) {
  const d = await prisma.a44MobileDevice.findUnique({
    where: { userId_deviceId: { userId: actor.id, deviceId } },
  });
  if (!d) return { wipe: false, state: "none" as const };
  const st = wipeState(d);
  return { wipe: st === "requested", state: st };
}
export async function confirmWipe(actor: Actor, deviceId: string) {
  const d = await prisma.a44MobileDevice.findUnique({
    where: { userId_deviceId: { userId: actor.id, deviceId } },
  });
  if (!d || !d.wipeRequestedAt) return fail(409, "No wipe was requested.");
  await prisma.a44MobileDevice.update({
    where: { id: d.id },
    data: { wipeConfirmedAt: new Date(), wipeRequestedAt: null },
  });
  await prisma.a43OfflinePack.deleteMany({ where: { userId: actor.id, deviceId } });
  await audit(actor.id, "mob.wipe.confirm", "A44MobileDevice", d.id, {});
  return { state: "confirmed" as const };
}
export async function overdueWipes(actor: Actor) {
  mustBeAdmin(actor);
  const rows = await prisma.a44MobileDevice.findMany({
    where: { wipeRequestedAt: { not: null }, wipeConfirmedAt: null },
    take: 500,
  });
  return rows
    .filter((r) => wipeOverdue(r.wipeRequestedAt, r.wipeConfirmedAt))
    .map((r) => ({ userId: r.userId, deviceId: r.deviceId, requestedAt: r.wipeRequestedAt }));
}
export { audit_ as auditStored };
