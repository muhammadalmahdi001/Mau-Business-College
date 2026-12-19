// A41 REL015 — maintenance-window management. Plans a window (planned needs 48 hours notice, emergency can start now; at most 12 hours), checks it against other windows and against scheduled examinations (an exam overlapping the window blocks a planned window), creates the live `MaintenanceWindow` that switches the portal to maintenance mode and a plan record (owner, scope, rollback note). Windows can be cancelled before they start, and are closed with a closing note.
import { prisma } from "./prisma.js";
import { overlaps, windowProblem } from "./a41-rel-rules.js";
import { fail, type Actor } from "./a41-kit.js";
import { mustManage, mustRead } from "./release-kit.js";
import { append } from "./deployment-audit-record-service.js";
export async function conflicts(startsAt: Date, endsAt: Date, ignoreId?: string) {
  const [wins, exams] = await Promise.all([
    prisma.maintenanceWindow.findMany({
      where: {
        active: true,
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
        ...(ignoreId ? { id: { not: ignoreId } } : {}),
      },
      take: 20,
    }),
    prisma.assessment.findMany({
      where: {
        isDraft: false,
        scheduledAt: { gte: new Date(startsAt.getTime() - 6 * 3_600_000), lte: endsAt },
      },
      select: {
        id: true,
        title: true,
        scheduledAt: true,
        durationMinutes: true,
        course: { select: { title: true } },
      },
      take: 100,
    }),
  ]);
  const hit = exams.filter(
    (e) =>
      e.scheduledAt &&
      overlaps(
        { startsAt, endsAt },
        {
          startsAt: e.scheduledAt,
          endsAt: new Date(e.scheduledAt.getTime() + (e.durationMinutes ?? 120) * 60_000),
        },
      ),
  );
  return {
    windows: wins.map((w) => ({ id: w.id, startsAt: w.startsAt, endsAt: w.endsAt })),
    exams: hit.map((e) => ({
      id: e.id,
      title: e.title,
      course: e.course.title,
      at: e.scheduledAt,
    })),
  };
}
export async function plan(
  actor: Actor,
  o: {
    startsAt: string;
    endsAt: string;
    kind: string;
    reason: string;
    owner: string;
    scope?: string[];
    rollbackNote?: string;
    acknowledgeConflicts?: boolean;
  },
  now = new Date(),
) {
  mustManage(actor);
  const startsAt = new Date(o.startsAt),
    endsAt = new Date(o.endsAt);
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()))
    return fail(400, "Use valid dates.");
  const bad = windowProblem(
    { startsAt, endsAt, kind: o.kind, reason: o.reason, owner: o.owner },
    now,
  );
  if (bad) return fail(400, bad);
  const c = await conflicts(startsAt, endsAt);
  if (c.windows.length) return fail(409, "Another maintenance window overlaps this time.");
  if (c.exams.length && !(o.kind === "emergency" && o.acknowledgeConflicts))
    return fail(
      409,
      `Examinations overlap this window: ${c.exams.map((e) => `${e.title} (${e.course})`).join(", ")}.${o.kind === "emergency" ? " For an emergency, acknowledge the conflict." : ""}`,
    );
  const w = await prisma.maintenanceWindow.create({
    data: {
      startsAt,
      endsAt,
      message: o.reason.trim(),
      allowRoles: ["SUPER_ADMIN", "ICT_ADMIN"],
      active: true,
      createdById: actor.id,
    },
  });
  const meta = await prisma.maintenanceWindowMeta.create({
    data: {
      windowId: w.id,
      kind: o.kind,
      scope: (o.scope ?? ["portal"]) as object,
      owner: o.owner.trim(),
      rollbackNote: o.rollbackNote?.trim() ?? null,
    },
  });
  await append(actor.id, "MAINTENANCE_PLANNED", {
    detail: { windowId: w.id, kind: o.kind, startsAt, endsAt },
  });
  try {
    await (await import("./downtime-notification-service.js")).sweep(now);
  } catch {
    /* the sweep will retry */
  }
  return { window: w, meta, examConflictsAcknowledged: c.exams.length };
}
export async function cancel(actor: Actor, windowId: string, now = new Date()) {
  mustManage(actor);
  const [w, m] = await Promise.all([
    prisma.maintenanceWindow.findUnique({ where: { id: windowId } }),
    prisma.maintenanceWindowMeta.findUnique({ where: { windowId } }),
  ]);
  if (!w || !m) return fail(404, "Window not found.");
  if (w.startsAt <= now)
    return fail(409, "A window that has started cannot be cancelled; close it instead.");
  await prisma.maintenanceWindow.update({ where: { id: windowId }, data: { active: false } });
  await prisma.maintenanceWindowMeta.update({
    where: { windowId },
    data: { status: "cancelled", closedAt: now },
  });
  await append(actor.id, "MAINTENANCE_CANCELLED", { detail: { windowId } });
  try {
    await (await import("./downtime-notification-service.js")).cancelled(windowId);
  } catch {
    /* best effort */
  }
  return { cancelled: true };
}
export async function close(actor: Actor, windowId: string, closingNote: string, now = new Date()) {
  mustManage(actor);
  if (closingNote.trim().length < 10)
    return fail(400, "Write what was done (at least 10 characters).");
  const w = await prisma.maintenanceWindow.findUnique({ where: { id: windowId } }),
    m = await prisma.maintenanceWindowMeta.findUnique({ where: { windowId } });
  if (!w || !m) return fail(404, "Window not found.");
  if (m.status === "completed" || m.status === "cancelled")
    return fail(409, `Already ${m.status}.`);
  if (w.startsAt > now) return fail(409, "The window has not started; cancel it instead.");
  await prisma.maintenanceWindow.update({
    where: { id: windowId },
    data: { active: false, endsAt: w.endsAt > now ? now : w.endsAt },
  });
  await prisma.maintenanceWindowMeta.update({
    where: { windowId },
    data: { status: "completed", closingNote: closingNote.trim(), closedAt: now },
  });
  await append(actor.id, "MAINTENANCE_CLOSED", { detail: { windowId } });
  return { closed: true };
}
export async function list(actor: Actor, now = new Date()) {
  mustRead(actor);
  const metas = await prisma.maintenanceWindowMeta.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    ws = new Map(
      (
        await prisma.maintenanceWindow.findMany({
          where: { id: { in: metas.map((m) => m.windowId) } },
        })
      ).map((w) => [w.id, w]),
    );
  return metas.map((m) => {
    const w = ws.get(m.windowId);
    return {
      windowId: m.windowId,
      kind: m.kind,
      owner: m.owner,
      scope: m.scope,
      status:
        m.status === "scheduled" && w && w.startsAt <= now && w.endsAt > now ? "active" : m.status,
      startsAt: w?.startsAt,
      endsAt: w?.endsAt,
      reason: w?.message,
      rollbackNote: m.rollbackNote,
      closingNote: m.closingNote,
    };
  });
}
