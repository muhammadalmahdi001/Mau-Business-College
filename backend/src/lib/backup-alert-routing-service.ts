// A39 BKP014 — backup alert routing and escalation. Routes say which role hears about a warning or critical backup problem first and who is told if nobody has resolved it after N minutes. raise() opens an alert and tells the first line; escalate() (run by the sweep) tells the next level once the wait has passed; resolve() closes it. With no routes configured, the old behaviour (tell super and ICT administrators) is kept.
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { rolesToAlert, routeProblem, type Route } from "./a39-bkp-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function setRoute(actor: { id: string; role: string }, r: Route) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = routeProblem(r);
  if (bad) return fail(400, bad);
  const row = await prisma.backupAlertRoute.upsert({
    where: { severity_role: { severity: r.severity, role: r.role } },
    create: { ...r, updatedById: actor.id },
    update: { level: r.level, escalateAfterMinutes: r.escalateAfterMinutes, updatedById: actor.id },
  });
  await audit(actor.id, "BACKUP_ACCESS", "BackupAlertRoute", row.id, {
    severity: r.severity,
    role: r.role,
  });
  return row;
}
export async function removeRoute(actor: { id: string; role: string }, id: string) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.backupAlertRoute.findUnique({ where: { id } });
  if (!r) return fail(404, "No such route.");
  await prisma.backupAlertRoute.delete({ where: { id } });
  await audit(actor.id, "BACKUP_ACCESS", "BackupAlertRoute", id, { removed: true });
  return { removed: true };
}
export const routes = async (actor: { role: string }) =>
  ADMINS.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.backupAlertRoute.findMany({
        orderBy: [{ severity: "asc" }, { level: "asc" }],
        take: 100,
      })
    : fail(403, "Not allowed.");
const tell = async (roles: string[], title: string, body: string) => {
  for (const role of roles)
    for (const id of await activeUsersWithRole(role, 5)) await notify(id, title, body);
};
export async function raise(
  severity: "warning" | "critical",
  title: string,
  detail: string,
  now = new Date(),
) {
  const open = await prisma.backupAlertEvent.findFirst({ where: { title, resolvedAt: null } });
  if (open) return { id: open.id, duplicate: true };
  const rs = (await prisma.backupAlertRoute.findMany({ where: { severity }, take: 50 })) as Route[];
  const roles = rs.length ? rolesToAlert(rs, severity, now, now) : ADMINS;
  const row = await prisma.backupAlertEvent.create({
    data: {
      severity,
      title,
      detail,
      openedAt: now,
      notifiedRoles: roles as never,
      lastCheckedAt: now,
    },
  });
  await tell(roles, title, detail);
  return { id: row.id, notified: roles };
}
export async function escalate(now = new Date()) {
  const open = await prisma.backupAlertEvent.findMany({ where: { resolvedAt: null }, take: 100 });
  let escalated = 0;
  for (const a of open) {
    const rs = (await prisma.backupAlertRoute.findMany({
      where: { severity: a.severity },
      take: 50,
    })) as Route[];
    if (!rs.length) continue;
    const should = rolesToAlert(rs, a.severity, a.openedAt, now),
      have = a.notifiedRoles as string[],
      fresh = should.filter((r) => !have.includes(r));
    if (!fresh.length) continue;
    await tell(fresh, `Escalated: ${a.title}`, a.detail);
    await prisma.backupAlertEvent.update({
      where: { id: a.id },
      data: { notifiedRoles: [...have, ...fresh] as never, lastCheckedAt: now },
    });
    escalated++;
  }
  return { open: open.length, escalated };
}
export async function resolve(actor: { id: string; role: string }, id: string, now = new Date()) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const a = await prisma.backupAlertEvent.findUnique({ where: { id } });
  if (!a) return fail(404, "No such alert.");
  if (a.resolvedAt) return fail(409, "Already resolved.");
  await prisma.backupAlertEvent.update({ where: { id }, data: { resolvedAt: now } });
  await audit(actor.id, "BACKUP_ACCESS", "BackupAlertEvent", id, { resolved: true });
  return { id, resolvedAt: now };
}
export const openAlerts = async (actor: { role: string }) =>
  ADMINS.includes(actor.role) || actor.role === "AUDITOR"
    ? prisma.backupAlertEvent.findMany({ orderBy: { openedAt: "desc" }, take: 50 })
    : fail(403, "Not allowed.");
