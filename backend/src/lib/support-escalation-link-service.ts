// A39 ONB022 — support escalation links. From any help article or troubleshooting guide, routes() offers the next step to a person — open a ticket, ask the trainer, contact the counsellor, call the ICT helpdesk, request an accommodation — each with whether it is available right now (helpdesk hours Monday-Friday 8:00-17:00 EAT). ticket() opens a support ticket already filled with what the person was reading, and every use is recorded so staff can see which articles send people to a person.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { audienceOf, escalationRoutes, prefillTicket } from "./a39-onb-rules.js";
import { createTicket } from "./support-service.js";
type Actor = { id: string; role: string };
const VIEW = ["SUPER_ADMIN", "QA_OFFICER", "ICT_ADMIN", "COUNSELLOR", "REGISTRAR"];
export async function routes(user: Actor, articleSlug?: string, now = new Date()) {
  const a = articleSlug
    ? await prisma.helpArticle.findUnique({
        where: { slug: articleSlug },
        select: { slug: true, title: true, escalationCategory: true },
      })
    : null;
  if (articleSlug && !a) return fail(404, "No such article.");
  const category = a?.escalationCategory ?? null;
  return {
    article: a ? { slug: a.slug, title: a.title } : null,
    routes: escalationRoutes({ audience: audienceOf(user.role), category }, now),
    prefill: prefillTicket(a ?? {}, category),
  };
}
export async function ticket(
  user: Actor,
  articleSlug: string | undefined,
  extra: { subject?: string; body?: string },
) {
  const a = articleSlug
    ? await prisma.helpArticle.findUnique({
        where: { slug: articleSlug },
        select: { slug: true, title: true, escalationCategory: true },
      })
    : null;
  const pre = prefillTicket(a ?? {}, a?.escalationCategory);
  const subject = (extra.subject ?? pre.subject).trim(),
    body = (extra.body ?? pre.body).trim();
  if (subject.length < 5) return fail(400, "Give the ticket a subject.");
  if (body.length < 10) return fail(400, "Describe what you need help with.");
  const t = (await createTicket(user, { subject, body })) as { id?: string } | undefined;
  await prisma.helpEscalation.create({
    data: {
      userId: user.id,
      articleSlug: a?.slug ?? null,
      route: "ticket",
      category: a?.escalationCategory ?? null,
      ticketId: t?.id ?? null,
    },
  });
  await audit(user.id, "HELP_ESCALATED", "HelpArticle", a?.slug ?? "general", { ticketId: t?.id });
  return { ticketId: t?.id ?? null, opened: true };
}
export async function record(user: Actor, route: string, articleSlug?: string) {
  if (!["trainer", "counsellor", "ict", "accessibility"].includes(route))
    return fail(400, "Unknown route.");
  await prisma.helpEscalation.create({
    data: { userId: user.id, articleSlug: articleSlug ?? null, route },
  });
  return { recorded: true };
}
export async function report(actor: { role: string }, days = 90, now = new Date()) {
  if (!VIEW.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.helpEscalation.findMany({
    where: { at: { gte: new Date(now.getTime() - days * 86_400_000) } },
    take: 20_000,
  });
  const by = new Map<string, number>();
  for (const r of rows) if (r.articleSlug) by.set(r.articleSlug, (by.get(r.articleSlug) ?? 0) + 1);
  const routes: Record<string, number> = {};
  for (const r of rows) routes[r.route] = (routes[r.route] ?? 0) + 1;
  return {
    total: rows.length,
    byRoute: routes,
    topArticles: [...by.entries()]
      .map(([slug, n]) => ({ slug, escalations: n }))
      .sort((a, b) => b.escalations - a.escalations)
      .slice(0, 10),
  };
}
