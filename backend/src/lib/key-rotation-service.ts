// A36 SEC021 — key rotation. A register of the keys and secrets the college relies on (by their environment-variable name — never the value), who owns each and how often it must change. People record each rotation; the daily sweep tells the owner and ICT 14 days ahead and again when overdue; the register shows what is overdue.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import { keyProblem, keyState, nextRotation, rotatedProblem } from "./a36-sec-rules.js";
const TEAM = ["ICT_ADMIN", "SUPER_ADMIN"];
const need = (a: { role: string }) => {
  if (!TEAM.includes(a.role)) fail(403, "Only the ICT office can manage keys.");
};
export async function registerKey(
  actor: { id: string; role: string },
  k: {
    name: string;
    purpose: string;
    rotateEveryDays: number;
    lastRotatedAt?: Date;
    ownerId?: string;
  },
  now = new Date(),
) {
  need(actor);
  const bad = keyProblem(k);
  if (bad) return fail(400, bad);
  const last = k.lastRotatedAt ?? now;
  const r = rotatedProblem(new Date(0), last, now);
  if (r) return fail(400, r);
  if (await prisma.keyRegisterEntry.findUnique({ where: { name: k.name } }))
    return fail(409, "That key is already registered.");
  const row = await prisma.keyRegisterEntry.create({
    data: {
      name: k.name,
      purpose: k.purpose.trim(),
      rotateEveryDays: k.rotateEveryDays,
      lastRotatedAt: last,
      nextDueAt: nextRotation(last, k.rotateEveryDays),
      ownerId: k.ownerId ?? actor.id,
    },
  });
  await audit(actor.id, "KEY_REGISTERED", "KeyRegisterEntry", row.id, { name: k.name });
  return row;
}
export async function recordRotation(
  actor: { id: string; role: string },
  id: string,
  rotatedAt?: Date,
  now = new Date(),
) {
  const k =
    (await prisma.keyRegisterEntry.findUnique({ where: { id } })) ?? fail(404, "Key not found.");
  if (!TEAM.includes(actor.role) && actor.id !== k.ownerId)
    return fail(403, "Only the owner or the ICT office can record a rotation.");
  const at = rotatedAt ?? now;
  const bad = rotatedProblem(k.lastRotatedAt, at, now);
  if (bad) return fail(400, bad);
  const row = await prisma.keyRegisterEntry.update({
    where: { id },
    data: { lastRotatedAt: at, nextDueAt: nextRotation(at, k.rotateEveryDays), dueAlertedAt: null },
  });
  await audit(actor.id, "KEY_ROTATED", "KeyRegisterEntry", id, { name: k.name });
  return row;
}
export async function retireKey(actor: { id: string; role: string }, id: string) {
  need(actor);
  const k = await prisma.keyRegisterEntry.findUnique({ where: { id } });
  if (!k) return fail(404, "Key not found.");
  await prisma.keyRegisterEntry.update({ where: { id }, data: { status: "retired" } });
  await audit(actor.id, "KEY_RETIRED", "KeyRegisterEntry", id);
  return { retired: true };
}
export async function register(actor: { role: string }, now = new Date()) {
  if (![...TEAM, "AUDITOR", "PRINCIPAL"].includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.keyRegisterEntry.findMany({
    where: { status: "active" },
    orderBy: { nextDueAt: "asc" },
    take: 200,
  });
  return rows.map((k) => ({
    ...k,
    state: keyState(k.nextDueAt, now),
    daysLeft: Math.ceil((k.nextDueAt.getTime() - now.getTime()) / 86_400_000),
  }));
}
export async function sweep(now = new Date()) {
  const rows = await prisma.keyRegisterEntry.findMany({
    where: {
      status: "active",
      nextDueAt: { lte: new Date(now.getTime() + 14 * 86_400_000) },
      OR: [
        { dueAlertedAt: null },
        { dueAlertedAt: { lt: new Date(now.getTime() - 7 * 86_400_000) } },
      ],
    },
    take: 200,
  });
  const ict = await activeUsersWithRole("ICT_ADMIN", 5);
  let alerted = 0;
  for (const k of rows) {
    const st = keyState(k.nextDueAt, now);
    await prisma.keyRegisterEntry.update({ where: { id: k.id }, data: { dueAlertedAt: now } });
    for (const u of new Set([k.ownerId, ...ict]))
      await notify(
        u,
        st === "overdue"
          ? `Key ${k.name} is overdue for rotation`
          : `Key ${k.name} is due for rotation`,
        `${k.purpose}. Due ${k.nextDueAt.toISOString().slice(0, 10)}.`,
      );
    alerted++;
  }
  return { alerted };
}
let timer: NodeJS.Timeout | null = null;
export const startKeySweep = () => {
  if (timer) return;
  timer = setInterval(() => void sweep().catch(() => undefined), 86_400_000);
  timer.unref?.();
};
export const stopKeySweep = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
