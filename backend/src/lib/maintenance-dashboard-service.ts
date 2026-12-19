// A39 ADM028 — maintenance-mode management. Builds the administrator's maintenance page: what is running now, what is scheduled, and the history of past windows with who set each one, how long it lasted and the audit entries around it. Starting and ending maintenance stays in maintenance-mode-service; this adds the view, cancelling a single future window, and the who/when history.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { windowMinutes, windowState } from "./a39-adm-rules.js";
import { mayAct } from "./area-delegation-service.js";
const ROLES = ["SUPER_ADMIN", "ICT_ADMIN"],
  VIEW = [...ROLES, "AUDITOR", "PRINCIPAL", "REGISTRAR", "QA_OFFICER"];
export async function dashboard(actor: { id: string; role: string }, days = 90, now = new Date()) {
  if (!VIEW.includes(actor.role) && !(await mayAct(actor, "maintenance_manage", ROLES)))
    return fail(403, "Not allowed.");
  const since = new Date(now.getTime() - Math.min(days, 365) * 86_400_000);
  const rows = await prisma.maintenanceWindow.findMany({
    where: { OR: [{ startsAt: { gte: since } }, { endsAt: { gt: now } }] },
    orderBy: { startsAt: "desc" },
    take: 200,
  });
  const ids = [...new Set(rows.map((r) => r.createdById))];
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, email: true },
  });
  const who = new Map(users.map((u) => [u.id, u.email]));
  const items = rows.map((w) => ({
    id: w.id,
    state: windowState(w, now),
    startsAt: w.startsAt,
    endsAt: w.endsAt,
    minutes: windowMinutes(w),
    message: w.message,
    allowRoles: w.allowRoles,
    setBy: who.get(w.createdById) ?? w.createdById,
    createdAt: w.createdAt,
  }));
  const done = items.filter((i) => i.state === "finished");
  return {
    now: items.find((i) => i.state === "running") ?? null,
    upcoming: items.filter((i) => i.state === "upcoming").reverse(),
    history: items.filter((i) => i.state === "finished" || i.state === "cancelled"),
    totals: {
      windows: done.length,
      minutes: done.reduce((n, i) => n + i.minutes, 0),
      longest: done.reduce((n, i) => Math.max(n, i.minutes), 0),
    },
  };
}
export async function cancel(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!(await mayAct(actor, "maintenance_manage", ROLES))) return fail(403, "Not allowed.");
  const w = await prisma.maintenanceWindow.findUnique({ where: { id } });
  if (!w) return fail(404, "No such window.");
  if (windowState(w, now) !== "upcoming")
    return fail(
      409,
      "Only a window that has not started can be cancelled. End a running window with End now.",
    );
  await prisma.maintenanceWindow.update({ where: { id }, data: { active: false } });
  await audit(actor.id, "MAINTENANCE_CANCELLED", "MaintenanceWindow", id);
  return { id, state: "cancelled" };
}
