// A35 COM022 — notification templates: reusable messages with {placeholders} and en/sw/fr variants per channel; validated on save (every placeholder declared and used), previewed with sample values, and used by the pipeline (`deliver({ template })`) which picks the person's language and falls back to English.
import { prisma } from "./prisma.js";
import { LANGS, pickTemplate, renderTemplate, templateProblem } from "./a35-com-rules.js";
import { deliver } from "./delivery-core.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
const EDITORS = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL"];
export async function saveTemplate(
  t: {
    key: string;
    language: string;
    channel: string;
    subject?: string | null;
    body: string;
    placeholders: string[];
  },
  actor: Actor,
) {
  if (!EDITORS.includes(actor.role)) fail(403, "You can't edit notification templates.");
  const bad = templateProblem(t);
  if (bad) fail(400, bad);
  const row = await prisma.notificationTemplate.upsert({
    where: { key_language_channel: { key: t.key, language: t.language, channel: t.channel } },
    create: {
      ...t,
      subject: t.subject ?? null,
      placeholders: t.placeholders as unknown as object,
      updatedById: actor.id,
    },
    update: {
      subject: t.subject ?? null,
      body: t.body,
      placeholders: t.placeholders as unknown as object,
      updatedById: actor.id,
      updatedAt: new Date(),
      active: true,
    },
  });
  await audit(actor.id, "COMM_TEMPLATE_SAVED", "NotificationTemplate", row.id, {
    key: t.key,
    language: t.language,
    channel: t.channel,
  });
  return row;
}
export async function listTemplates(key?: string) {
  const rows = await prisma.notificationTemplate.findMany({
    where: key ? { key } : {},
    orderBy: [{ key: "asc" }, { language: "asc" }],
    take: 500,
  });
  const by = new Map<string, typeof rows>();
  for (const r of rows) by.set(r.key, [...(by.get(r.key) ?? []), r]);
  return [...by.entries()].map(([k, v]) => ({
    key: k,
    variants: v.map((x) => ({
      id: x.id,
      language: x.language,
      channel: x.channel,
      active: x.active,
      subject: x.subject,
      body: x.body,
      placeholders: x.placeholders,
    })),
    missingLanguages: LANGS.filter((l) => !v.some((x) => x.language === l)),
  }));
}
export async function previewTemplate(
  key: string,
  language: string,
  channel: string,
  vars: Record<string, string | number>,
) {
  const all = await prisma.notificationTemplate.findMany({ where: { key } });
  const t = pickTemplate(
    all.map((x) => ({ ...x, placeholders: x.placeholders as string[] })),
    language,
    channel,
  );
  if (!t) return fail(404, "No template for that key and channel.");
  const r = renderTemplate(t, vars);
  return { usedLanguage: t.language, ...r };
}
export async function setActive(id: string, active: boolean, actor: Actor) {
  if (!EDITORS.includes(actor.role)) fail(403, "You can't edit notification templates.");
  const row = await prisma.notificationTemplate.update({ where: { id }, data: { active } });
  await audit(actor.id, "COMM_TEMPLATE_ACTIVE", "NotificationTemplate", id, { active });
  return row;
}
export async function deleteTemplate(id: string, actor: Actor) {
  if (!EDITORS.includes(actor.role)) fail(403, "You can't edit notification templates.");
  await prisma.notificationTemplate.delete({ where: { id } });
  await audit(actor.id, "COMM_TEMPLATE_DELETED", "NotificationTemplate", id);
  return { deleted: true };
}
export async function sendFromTemplate(
  userId: string,
  key: string,
  vars: Record<string, string | number>,
  opts: {
    category?: string;
    channels?: ("in_app" | "email" | "sms" | "push")[];
    priority?: "normal" | "urgent";
  },
  actor: Actor,
) {
  if (!EDITORS.includes(actor.role) && actor.role !== "TRAINER")
    fail(403, "You can't send messages.");
  if (!(await prisma.notificationTemplate.count({ where: { key, active: true } })))
    fail(404, "No active template with that key.");
  return deliver({
    userId,
    title: key,
    body: "",
    category: opts.category ?? "announcement",
    channels: opts.channels ?? ["in_app", "email"],
    priority: opts.priority,
    template: { key, vars },
    ref: `${key}:${JSON.stringify(vars)}`,
  });
}
