// A39 ONB011 — academic-integrity guidance. Serves the guidance page (starter text, editable by staff as a help article), records that a person has read and acknowledged it with the date, and reports who has and has not — by role — so the quality office can follow up. The acknowledgement is a record only; it never blocks access to the platform.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { seedStarter } from "./help-seed.js";
import { acknowledge, open as openArticle, type Actor } from "./help-article-kit.js";
import { audienceOf } from "./a39-onb-rules.js";
const SLUG = "guidance-academic-integrity",
  VIEW = ["SUPER_ADMIN", "QA_OFFICER", "PRINCIPAL", "REGISTRAR", "AUDITOR"];
export async function page(user: Actor) {
  await seedStarter();
  return openArticle(user, SLUG, ["policy_page"]);
}
export const acknowledgeRead = (user: Actor) => acknowledge(user, SLUG);
export async function status(user: Actor) {
  const a = await prisma.helpArticle.findUnique({ where: { slug: SLUG } });
  if (!a) return { acknowledged: false };
  const p = await prisma.helpProgress.findUnique({
    where: { userId_articleId: { userId: user.id, articleId: a.id } },
  });
  return { acknowledged: !!p?.completedAt, acknowledgedAt: p?.completedAt ?? null };
}
export async function coverage(actor: { role: string }) {
  if (!VIEW.includes(actor.role)) return fail(403, "Not allowed.");
  const a = await prisma.helpArticle.findUnique({ where: { slug: SLUG } });
  if (!a) return { acknowledged: 0, byAudience: {} };
  const rows = await prisma.helpProgress.findMany({
    where: { articleId: a.id, completedAt: { not: null } },
    take: 20_000,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, role: true },
  });
  const by: Record<string, number> = {};
  for (const u of users) {
    const k = audienceOf(u.role);
    by[k] = (by[k] ?? 0) + 1;
  }
  const totals = await prisma.user.groupBy({
    by: ["role"],
    where: { isActive: true },
    _count: { _all: true },
  });
  const pop: Record<string, number> = {};
  for (const t of totals) {
    const k = audienceOf(t.role);
    pop[k] = (pop[k] ?? 0) + t._count._all;
  }
  return {
    acknowledged: rows.length,
    byAudience: Object.fromEntries(
      Object.keys({ ...by, ...pop }).map((k) => [
        k,
        {
          acknowledged: by[k] ?? 0,
          of: pop[k] ?? 0,
          pct: pop[k] ? Math.round(((by[k] ?? 0) / pop[k]) * 100) : 0,
        },
      ]),
    ),
  };
}
