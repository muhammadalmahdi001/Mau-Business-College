// A44 EXTN017 — custom notification templates: administrators edit the wording of each automatic message per language using only the placeholders that event provides; unsafe markup is refused, defaults are kept, and send() renders and delivers.
import { prisma } from "./prisma.js";
import {
  templateProblems,
  renderTemplate,
  NOTIF_EVENTS,
  DEFAULT_TEMPLATES,
} from "./a44-extn-rules.js";
import { fail, audit, notify, mustBeAdmin, type Actor } from "./a44-kit.js";

export const events = () =>
  Object.entries(NOTIF_EVENTS).map(([event, placeholders]) => ({ event, placeholders }));
export async function set(
  actor: Actor,
  event: string,
  locale: string,
  subject: string,
  body: string,
) {
  mustBeAdmin(actor);
  const p = templateProblems(event, subject, body);
  if (p.length) fail(400, p[0]);
  if (!/^[a-z]{2,3}(-[A-Z]{2})?$/.test(locale)) fail(400, "Locale must look like en or sw.");
  const r = await prisma.a44NotifTemplate.upsert({
    where: { event_locale: { event, locale } },
    update: { subject, body, active: true, updatedById: actor.id, updatedAt: new Date() },
    create: { event, locale, subject, body, updatedById: actor.id },
  });
  await audit(actor.id, "extn.notif_template.set", "A44NotifTemplate", r.id, { event, locale });
  return r;
}
export async function resolve(event: string, locale = "en") {
  if (!NOTIF_EVENTS[event]) return fail(404, "Unknown event.");
  const row =
    (await prisma.a44NotifTemplate.findUnique({ where: { event_locale: { event, locale } } })) ??
    (locale !== "en"
      ? await prisma.a44NotifTemplate.findUnique({
          where: { event_locale: { event, locale: "en" } },
        })
      : null);
  return row?.active
    ? { subject: row.subject, body: row.body, source: "custom" as const }
    : { ...DEFAULT_TEMPLATES[event], source: "default" as const };
}
export async function preview(
  actor: Actor,
  event: string,
  locale: string,
  vars: Record<string, string | number>,
) {
  mustBeAdmin(actor);
  const t = await resolve(event, locale);
  return {
    source: t.source,
    subject: renderTemplate(t.subject, vars),
    body: renderTemplate(t.body, vars),
  };
}
export async function send(
  userId: string,
  event: string,
  vars: Record<string, string | number>,
  locale = "en",
) {
  const t = await resolve(event, locale);
  await notify(userId, renderTemplate(t.subject, vars), renderTemplate(t.body, vars));
  return { sent: true, source: t.source };
}
export async function reset(actor: Actor, event: string, locale: string) {
  mustBeAdmin(actor);
  const r = await prisma.a44NotifTemplate.deleteMany({ where: { event, locale } });
  await audit(actor.id, "extn.notif_template.reset", "A44NotifTemplate", `${event}:${locale}`, {});
  return { reset: r.count };
}
export async function list(actor: Actor) {
  mustBeAdmin(actor);
  return prisma.a44NotifTemplate.findMany({
    orderBy: [{ event: "asc" }, { locale: "asc" }],
    take: 300,
  });
}
