// A35 COM002 — email notifications: send to a user through the delivery pipeline (consent, quiet hours, bounces, retries) over SMTP (lib/smtp-client.ts). BLACK: no SMTP server can be reached from this build, so only the adapter, rules and a fake transport are tested.
import { smtpConfigFromEnv } from "./smtp-client.js";
import { dispatchNotification } from "./notify.js";
import { emailProblem } from "./a35-com-rules.js";
import { deliver } from "./delivery-core.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export const emailStatus = (env: NodeJS.ProcessEnv = process.env) => {
  const c = smtpConfigFromEnv();
  return {
    configured: !!c,
    from: c?.from ?? null,
    hint: c ? null : "Set SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_FROM to enable email.",
  };
};
export async function sendEmailToUser(
  userId: string,
  m: {
    title: string;
    body: string;
    category?: string;
    priority?: "normal" | "urgent";
    ref?: string;
  },
  actor: Actor,
) {
  if (
    ![
      "SUPER_ADMIN",
      "ICT_ADMIN",
      "REGISTRAR",
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
      "TRAINER",
      "ADMISSIONS_OFFICER",
      "FINANCE_OFFICER",
    ].includes(actor.role)
  )
    fail(403, "You can't send email.");
  const bad = emailProblem("a@b.co", m.title, m.body);
  if (bad) fail(400, bad);
  const r = await deliver({
    userId,
    title: m.title,
    body: m.body,
    category: m.category ?? "announcement",
    priority: m.priority,
    channels: ["email"],
    ref: m.ref,
  });
  await audit(actor.id, "COMM_EMAIL_SENT", "User", userId, {
    status: r[0]?.status,
    category: m.category ?? "announcement",
  });
  return r[0];
}
/** Sends one message straight through SMTP to check the setup; an administrator only. */
export async function sendTestEmail(to: string, actor: Actor) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role))
    fail(403, "Only an administrator can test email.");
  const bad = emailProblem(to, "Email test", "This is a test message from the college LMS.");
  if (bad) fail(400, bad);
  const r = await dispatchNotification({
    channel: "email",
    to,
    title: "Email test",
    body: "This is a test message from the college LMS.",
  });
  await audit(actor.id, "COMM_EMAIL_TEST", "System", "smtp", { sent: r.sent });
  return { ...r, status: emailStatus() };
}
