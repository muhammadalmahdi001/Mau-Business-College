// A45 INTG015 — email service integration: mail goes out through one gate that checks the address, the suppression list (hard bounces and opt-outs) and a per-person daily limit, fills a template from a fixed set of variables, strips header-injection characters from the subject, logs every attempt without the address, and turns bounce reports into suppressions.
import { prisma } from "./prisma.js";
import {
  renderTemplate,
  cleanSubject,
  emailDecision,
  bounceKind,
  validEmail,
} from "./a45-intg-rules.js";
import { reportOutcome } from "./integration-failure-alerts-service.js";
import { dispatchNotification } from "./notify.js";
import { emailStatus } from "./email-notification-service.js";
import {
  fail,
  audit,
  bounded,
  env,
  mustRegistryIntg,
  mustViewIntg,
  mustAdminIntg,
  type Actor,
} from "./a45-intg-kit.js";

export const TEMPLATES: Record<string, { subject: string; body: string }> = {
  welcome: {
    subject: "Welcome to {{college}}",
    body: "Hello {{name}},\n\nYour {{college}} learning account is ready. Sign in here: {{link}}\n",
  },
  deadline_reminder: {
    subject: "Reminder: {{course}} is due {{date}}",
    body: "Hello {{name}},\n\nThis is a reminder that work for {{course}} is due on {{date}}.\nOpen it here: {{link}}\n",
  },
  results_ready: {
    subject: "Your {{course}} results are ready",
    body: "Hello {{name}},\n\nYour results for {{course}} are available: {{link}}\n",
  },
};
export type Mailer = (
  to: string,
  subject: string,
  body: string,
) => Promise<{ sent: boolean; code?: number; reason?: string }>;
export const realMailer: Mailer = async (to, subject, body) => {
  const r = await dispatchNotification({ channel: "email", to, title: subject, body });
  return { sent: r.sent, reason: r.reason };
};
const capPerDay = () => bounded(Number(env("EMAIL_DAILY_CAP") || 5), 5, 1, 100);
export async function send(
  actor: Actor,
  i: {
    userId: string;
    templateKey?: string;
    subject?: string;
    body?: string;
    vars?: Record<string, string>;
    urgent?: boolean;
  },
  mailer: Mailer = realMailer,
  now = new Date(),
) {
  mustRegistryIntg(actor);
  const u = await prisma.user.findUnique({
    where: { id: i.userId },
    select: { id: true, email: true, isActive: true },
  });
  if (!u || !u.isActive) return fail(404, "Recipient not found.");
  const t = i.templateKey ? TEMPLATES[i.templateKey] : null;
  if (i.templateKey && !t)
    return fail(400, `Unknown template. Use one of ${Object.keys(TEMPLATES).join(", ")}.`);
  const subj = renderTemplate(t?.subject ?? i.subject ?? "", i.vars ?? {}),
    body = renderTemplate(t?.body ?? i.body ?? "", i.vars ?? {});
  if (subj.unknown.length || body.unknown.length)
    fail(
      400,
      `Unknown or missing variable: ${[...new Set([...subj.unknown, ...body.unknown])].join(", ")}.`,
    );
  const subject = cleanSubject(subj.text);
  if (!subject || body.text.trim().length < 5) fail(400, "Write a subject and a message.");
  const [sup, today] = await Promise.all([
    prisma.a45IntgEmailSuppression.findFirst({ where: { email: u.email.toLowerCase() } }),
    prisma.a45IntgEmailLog.count({
      where: {
        userId: u.id,
        status: "sent",
        createdAt: { gte: new Date(now.getTime() - 86_400_000) },
      },
    }),
  ]);
  const d = emailDecision({
    email: u.email,
    suppressed: !!sup,
    sentToday: today,
    dailyCap: capPerDay(),
    urgent: i.urgent,
  });
  const domain = u.email.split("@")[1] ?? "";
  if (!d.ok) {
    await prisma.a45IntgEmailLog.create({
      data: {
        actorId: actor.id,
        userId: u.id,
        toDomain: domain,
        templateKey: i.templateKey ?? "custom",
        subject,
        status: "blocked",
        reason: d.reason ?? null,
      },
    });
    return { sent: false, reason: d.reason };
  }
  let r: { sent: boolean; reason?: string };
  try {
    r = await mailer(u.email, subject, body.text);
  } catch (e) {
    r = { sent: false, reason: String((e as Error).message).slice(0, 200) };
  }
  await prisma.a45IntgEmailLog.create({
    data: {
      actorId: actor.id,
      userId: u.id,
      toDomain: domain,
      templateKey: i.templateKey ?? "custom",
      subject,
      status: r.sent ? "sent" : "failed",
      reason: r.reason ?? null,
    },
  });
  await reportOutcome("email", r.sent || /not configured/i.test(r.reason ?? ""), r.reason);
  return { sent: r.sent, reason: r.reason ?? null };
}
export async function bounce(actor: Actor | null, email: string, smtpCode: number) {
  if (actor) mustAdminIntg(actor);
  if (!validEmail(email)) return fail(400, "Not a valid address.");
  const kind = bounceKind(smtpCode);
  if (kind !== "hard") return { suppressed: false, kind };
  const e = email.toLowerCase();
  if (!(await prisma.a45IntgEmailSuppression.findFirst({ where: { email: e } })))
    await prisma.a45IntgEmailSuppression.create({
      data: { email: e, reason: `hard bounce ${smtpCode}` },
    });
  if (actor)
    await audit(actor.id, "intg.email.suppress", "A45IntgEmailSuppression", "bounce", {
      code: smtpCode,
    });
  return { suppressed: true, kind };
}
export async function unsuppress(actor: Actor, email: string) {
  mustAdminIntg(actor);
  const r = await prisma.a45IntgEmailSuppression.deleteMany({
    where: { email: email.toLowerCase() },
  });
  await audit(actor.id, "intg.email.unsuppress", "A45IntgEmailSuppression", "manual", {});
  return { removed: r.count };
}
export const status = () => ({
  ...emailStatus(),
  dailyCapPerPerson: capPerDay(),
  templates: Object.keys(TEMPLATES),
});
export async function log(actor: Actor, limit = 100) {
  mustViewIntg(actor);
  return prisma.a45IntgEmailLog.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 100, 1, 500),
  });
}
export async function suppressed(actor: Actor) {
  mustViewIntg(actor);
  return prisma.a45IntgEmailSuppression.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
}
