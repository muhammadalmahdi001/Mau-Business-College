// A35 COM003 — SMS gateway integration: Africa's Talking adapter (lib/notify.ts) behind the pipeline; number normalisation, segment counts and a send-to-user path that honours consent (SMS is opt-in). BLACK: no gateway credentials here, so only the adapter parsing, rules and a fake transport are tested.
import { normaliseKenyanPhone, smsSegments } from "./a35-com-rules.js";
import { sendSms } from "./notify.js";
import { deliver } from "./delivery-core.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export const smsStatus = (env: NodeJS.ProcessEnv = process.env) => ({
  configured: !!(env.AFRICASTALKING_API_KEY && env.AFRICASTALKING_USERNAME),
  sandbox: env.AFRICASTALKING_USERNAME === "sandbox",
  senderId: env.AFRICASTALKING_SENDER_ID ?? null,
});
export function previewSms(text: string, phone: string) {
  const to = normaliseKenyanPhone(phone);
  return {
    to,
    valid: !!to,
    characters: text.length,
    segments: smsSegments(text),
    tooLong: text.length > 320,
  };
}
export async function sendSmsToUser(
  userId: string,
  m: { title: string; body: string; category?: string; priority?: "normal" | "urgent" },
  actor: Actor,
) {
  if (
    ![
      "SUPER_ADMIN",
      "ICT_ADMIN",
      "REGISTRAR",
      "PRINCIPAL",
      "DEPUTY_PRINCIPAL",
      "FINANCE_OFFICER",
      "EXAMINATION_OFFICER",
    ].includes(actor.role)
  )
    fail(403, "You can't send SMS.");
  if (`${m.title}: ${m.body}`.length > 320)
    fail(400, "An SMS can be at most 320 characters including the title.");
  const r = await deliver({
    userId,
    title: m.title,
    body: m.body,
    category: m.category ?? "announcement",
    priority: m.priority,
    channels: ["sms"],
  });
  await audit(actor.id, "COMM_SMS_SENT", "User", userId, { status: r[0]?.status });
  return r[0];
}
/** Direct gateway call for the administrator's own set-up check. */
export async function sendTestSms(phone: string, actor: Actor) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role))
    fail(403, "Only an administrator can test SMS.");
  const r = await sendSms({
    channel: "sms",
    to: phone,
    title: "SMS test",
    body: "College LMS test message",
  });
  await audit(actor.id, "COMM_SMS_TEST", "System", "sms", { sent: r.sent });
  return { ...r, status: smsStatus() };
}
