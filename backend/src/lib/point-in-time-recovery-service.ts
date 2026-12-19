// A39 BKP009 — point-in-time database recovery. Holds the PITR setting (window, whether log archiving is on, when the archive last advanced) and answers "can we recover to this moment?" from the base backups still held. The archiver reports progress with markArchived(); recoverableTo() is a pure calculation over those facts.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { canRecoverTo, pitrProblem, recoverableWindow } from "./a39-bkp-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
const cfg = async () =>
  (await prisma.pitrConfig.findFirst({ orderBy: { updatedAt: "desc" } })) ?? null;
export async function configure(
  actor: { id: string; role: string },
  c: { enabled: boolean; windowHours: number },
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = pitrProblem(c);
  if (bad) return fail(400, bad);
  const cur = await cfg();
  const row = cur
    ? await prisma.pitrConfig.update({
        where: { id: cur.id },
        data: {
          enabled: c.enabled,
          windowHours: c.windowHours,
          updatedById: actor.id,
          updatedAt: now,
        },
      })
    : await prisma.pitrConfig.create({
        data: { enabled: c.enabled, windowHours: c.windowHours, updatedById: actor.id },
      });
  await audit(actor.id, "DR_PROCEDURE_SAVED", "PitrConfig", row.id, c);
  return row;
}
export async function markArchived(actor: { id: string; role: string }, archivedAt: Date) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const cur = await cfg();
  if (!cur) return fail(409, "Configure point-in-time recovery first.");
  if (archivedAt.getTime() > Date.now() + 60_000)
    return fail(400, "The archive time is in the future.");
  return prisma.pitrConfig.update({ where: { id: cur.id }, data: { lastArchivedAt: archivedAt } });
}
export async function window(actor: { role: string }, now = new Date()) {
  if (![...ADMINS, "AUDITOR", "PRINCIPAL"].includes(actor.role)) return fail(403, "Not allowed.");
  const cur = await cfg();
  if (!cur) return { configured: false, window: null };
  const bases = (
    await prisma.backupRun.findMany({
      where: { kind: "db", status: "success", expired: false },
      orderBy: { startedAt: "desc" },
      take: 200,
      select: { startedAt: true },
    })
  ).map((b) => b.startedAt);
  return {
    configured: true,
    enabled: cur.enabled,
    windowHours: cur.windowHours,
    lastArchivedAt: cur.lastArchivedAt,
    window: recoverableWindow(cur, bases, now),
  };
}
export async function canRecover(actor: { role: string }, target: Date, now = new Date()) {
  const w = await window(actor, now);
  if (!("window" in w) || !w.window)
    return {
      possible: false,
      reason:
        "No recoverable window: enable PITR, keep log archiving running and hold at least one base backup.",
    };
  const ok = canRecoverTo(w.window, target);
  return {
    possible: ok,
    window: w.window,
    reason: ok
      ? "Inside the recoverable window."
      : target < w.window.from
        ? "Older than the oldest base backup or the window."
        : "Newer than the last archived log.",
  };
}
