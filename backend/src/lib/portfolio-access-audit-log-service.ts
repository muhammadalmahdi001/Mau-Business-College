// A41 PORT020 — portfolio access audit log. Every view by someone other than the owner, every share opening, every export and every feedback is written to `PortfolioAccessLog` (who, role, how, what). A learner sees who looked at their portfolio; the auditor and registrar search the whole log.
import { prisma } from "./prisma.js";
import { addDays, mustBeRole, pageOf, type Actor } from "./a41-kit.js";
import { studentOfUser } from "./portfolio-kit.js";
const AUDIT = ["SUPER_ADMIN", "AUDITOR", "REGISTRAR", "QA_OFFICER", "PRINCIPAL"];
export async function mine(actor: Actor, days = 180, now = new Date()) {
  const st = await studentOfUser(actor.id);
  const rows = await prisma.portfolioAccessLog.findMany({
    where: {
      studentId: st.id,
      viewerUserId: { not: actor.id },
      createdAt: { gte: addDays(now, -Math.min(days, 730)) },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return rows.map((r) => ({
    at: r.createdAt,
    viewerRole: r.viewerRole,
    via: r.via,
    action: r.action,
    itemId: r.itemId,
  }));
}
export async function search(
  actor: Actor,
  o: {
    studentId?: string;
    viewerUserId?: string;
    via?: string;
    from?: Date;
    to?: Date;
    page?: number;
  },
  now = new Date(),
) {
  mustBeRole(actor, AUDIT);
  const pg = pageOf(o.page, 50, 100),
    where = {
      ...(o.studentId ? { studentId: o.studentId } : {}),
      ...(o.viewerUserId ? { viewerUserId: o.viewerUserId } : {}),
      ...(o.via ? { via: o.via } : {}),
      createdAt: { gte: o.from ?? addDays(now, -90), ...(o.to ? { lte: o.to } : {}) },
    };
  const [total, rows] = await Promise.all([
    prisma.portfolioAccessLog.count({ where }),
    prisma.portfolioAccessLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: pg.skip,
      take: pg.take,
    }),
  ]);
  return { total, page: pg.page, rows };
}
export async function summary(actor: Actor, days = 30, now = new Date()) {
  mustBeRole(actor, AUDIT);
  const g = await prisma.portfolioAccessLog.groupBy({
    by: ["via", "viewerRole"],
    where: { createdAt: { gte: addDays(now, -Math.min(days, 365)) } },
    _count: { _all: true },
  });
  return g
    .map((x) => ({ via: x.via, viewerRole: x.viewerRole, count: x._count._all }))
    .sort((a, b) => b.count - a.count);
}
