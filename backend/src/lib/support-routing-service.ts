// A37 SUP005 — support-team routing. Coordinators define ordered rules (category + optional keywords → team role, or a named person, with an optional priority boost). When a ticket is raised
// the first matching rule picks the assignee: the named person if they are under capacity (25 open), else the least-loaded active member of that team. With no rule the old category→owner
// routing still applies. preview() shows where a ticket would go without creating one.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { routeRuleProblem, routeTicket, type RouteRule, type Team } from "./a37-sup-rules.js";
const ADMINS = ["SUPER_ADMIN", "REGISTRAR", "COUNSELLOR", "ICT_ADMIN", "PRINCIPAL"];
const rules = async (): Promise<RouteRule[]> =>
  (
    await prisma.supportRoutingRule.findMany({
      where: { active: true },
      orderBy: { order: "asc" },
      take: 200,
    })
  ).map((r) => ({
    id: r.id,
    category: r.category,
    keywords: r.keywords as string[],
    teamRole: r.teamRole,
    assigneeUserId: r.assigneeUserId,
    priorityBoost: r.priorityBoost,
    order: r.order,
    active: r.active,
  }));
async function team(roles: string[]): Promise<Team[]> {
  const us = await prisma.user.findMany({
    where: { role: { in: roles as never[] }, isActive: true },
    select: { id: true, role: true },
    take: 500,
  });
  if (!us.length) return [];
  const loads = await prisma.helpdeskTicket.groupBy({
    by: ["assignedToId"],
    where: {
      assignedToId: { in: us.map((u) => u.id) },
      status: { in: ["open", "in_progress", "escalated"] },
    },
    _count: { _all: true },
  });
  const m = new Map(loads.map((l) => [l.assignedToId, l._count._all]));
  return us.map((u) => ({ userId: u.id, role: u.role, openLoad: m.get(u.id) ?? 0 }));
}
export async function route(t: { category: string; subject: string; body: string }) {
  const rs = await rules();
  if (!rs.length)
    return { assigneeId: null, ruleId: null, boost: false, reason: "no routing rules defined" };
  return routeTicket(
    rs,
    { category: t.category, text: `${t.subject} ${t.body}` },
    await team([...new Set(rs.map((r) => r.teamRole))]),
  );
}
export const preview = (
  actor: { role: string },
  t: { category: string; subject: string; body: string },
) => (ADMINS.includes(actor.role) ? route(t) : fail(403, "Not allowed."));
export async function saveRule(
  actor: { id: string; role: string },
  r: {
    id?: string;
    category: string;
    keywords: string[];
    teamRole: string;
    assigneeUserId?: string;
    priorityBoost?: boolean;
    order?: number;
    active?: boolean;
  },
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = routeRuleProblem(r);
  if (bad) return fail(400, bad);
  if (
    r.assigneeUserId &&
    !(await prisma.user.findFirst({
      where: { id: r.assigneeUserId, isActive: true, role: r.teamRole as never },
      select: { id: true },
    }))
  )
    return fail(400, "The named person must be an active member of that team.");
  const data = {
    category: r.category,
    keywords: r.keywords.map((k) => k.trim()) as never,
    teamRole: r.teamRole,
    assigneeUserId: r.assigneeUserId ?? null,
    priorityBoost: !!r.priorityBoost,
    order: r.order ?? 100,
    active: r.active ?? true,
  };
  const row = r.id
    ? await prisma.supportRoutingRule.update({ where: { id: r.id }, data })
    : await prisma.supportRoutingRule.create({ data: { ...data, createdById: actor.id } });
  await audit(actor.id, "SUPPORT_ROUTING_RULE_SAVED", "SupportRoutingRule", row.id, data);
  return row;
}
export const list = (actor: { role: string }) =>
  ADMINS.includes(actor.role)
    ? prisma.supportRoutingRule.findMany({ orderBy: { order: "asc" }, take: 200 })
    : fail(403, "Not allowed.");
export const remove = async (actor: { id: string; role: string }, id: string) => {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  await prisma.supportRoutingRule.delete({ where: { id } });
  await audit(actor.id, "SUPPORT_ROUTING_RULE_REMOVED", "SupportRoutingRule", id);
  return { removed: true };
};
