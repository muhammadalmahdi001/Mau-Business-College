// A39 BKP008 — scheduled restoration tests. A drill schedule says "restore the database every 90 days"; remindDue() (daily sweep) notifies the owner and ICT when a drill is due within 14 days or overdue, and complete() records the drill as DR evidence (reusing disaster-recovery-service.recordRestoreTest) and moves the next due date.
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { drillProblem, drillState } from "./a39-bkp-rules.js";
import { recordRestoreTest } from "./disaster-recovery-service.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function schedule(
  actor: { id: string; role: string },
  d: { area: string; everyDays: number; firstDueAt?: Date; ownerId?: string },
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = drillProblem(d);
  if (bad) return fail(400, bad);
  const due = d.firstDueAt ?? new Date(now.getTime() + d.everyDays * 86_400_000);
  const row = await prisma.restoreDrillSchedule.upsert({
    where: { area: d.area.trim() },
    create: {
      area: d.area.trim(),
      everyDays: d.everyDays,
      nextDueAt: due,
      ownerId: d.ownerId ?? actor.id,
    },
    update: {
      everyDays: d.everyDays,
      nextDueAt: due,
      ownerId: d.ownerId ?? actor.id,
      enabled: true,
    },
  });
  await audit(actor.id, "DR_RESTORE_TEST", "RestoreDrillSchedule", row.id, { scheduled: true });
  return row;
}
export async function board(actor: { role: string }, now = new Date()) {
  if (![...ADMINS, "AUDITOR", "PRINCIPAL"].includes(actor.role)) return fail(403, "Not allowed.");
  return (
    await prisma.restoreDrillSchedule.findMany({
      where: { enabled: true },
      orderBy: { nextDueAt: "asc" },
      take: 50,
    })
  ).map((s) => ({ ...s, ...drillState(s.nextDueAt, now) }));
}
export async function complete(
  actor: { id: string; role: string },
  id: string,
  t: { passed: boolean; minutesTaken: number; findings: string[]; reportRef: string },
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const s = await prisma.restoreDrillSchedule.findUnique({ where: { id } });
  if (!s) return fail(404, "No such drill schedule.");
  const rec = await recordRestoreTest(actor, { performedBy: actor.id, area: s.area, ...t }, now);
  await prisma.restoreDrillSchedule.update({
    where: { id },
    data: {
      lastDoneAt: now,
      nextDueAt: new Date(now.getTime() + s.everyDays * 86_400_000),
      lastNotifiedAt: null,
    },
  });
  return { ...rec, nextDueAt: new Date(now.getTime() + s.everyDays * 86_400_000) };
}
export async function remindDue(now = new Date()) {
  const rows = await prisma.restoreDrillSchedule.findMany({
    where: { enabled: true, nextDueAt: { lte: new Date(now.getTime() + 14 * 86_400_000) } },
    take: 100,
  });
  let sent = 0;
  for (const s of rows) {
    if (s.lastNotifiedAt && now.getTime() - s.lastNotifiedAt.getTime() < 7 * 86_400_000) continue;
    const st = drillState(s.nextDueAt, now);
    const text =
      st.state === "overdue"
        ? `The ${s.area} restore drill is ${st.days} day(s) overdue.`
        : `The ${s.area} restore drill is due in ${st.days} day(s).`;
    await notify(s.ownerId, "Restore drill due", text);
    for (const u of await activeUsersWithRole("ICT_ADMIN", 3))
      if (u !== s.ownerId) await notify(u, "Restore drill due", text);
    await prisma.restoreDrillSchedule.update({
      where: { id: s.id },
      data: { lastNotifiedAt: now },
    });
    sent++;
  }
  return { due: rows.length, notified: sent };
}
