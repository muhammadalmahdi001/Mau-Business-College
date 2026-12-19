// A45 AI074 — AI privacy and sensitive-data controls: before text goes to a provider, personal data (e-mail, phone, ID number, card number, passwords) is removed or the request is refused, according to the mode an administrator chose; staff can test what would be removed without sending anything.
import { prisma } from "./prisma.js";
import {
  privacyDecision,
  privacyBlockMessage,
  PRIVACY_MODES,
  type PrivacyMode,
} from "./a45-ai-rules.js";
import {
  fail,
  audit,
  mustAdminAi,
  mustViewAi,
  getPolicy,
  setPolicy,
  type Actor,
} from "./a45-ai-kit.js";

export const currentMode = () => getPolicy<PrivacyMode>("privacy_mode", "redact");
export async function setMode(actor: Actor, mode: string) {
  mustAdminAi(actor);
  if (!(PRIVACY_MODES as string[]).includes(mode))
    return fail(400, `Mode must be one of ${PRIVACY_MODES.join(", ")}.`);
  await setPolicy(actor, "privacy_mode", mode);
  await audit(actor.id, "ai.privacy.mode", "A45AiPolicy", "privacy_mode", { mode });
  return { mode };
}
/** Applied by the gateway to every user-typed message. Returns the text to send, or a refusal. */
export async function apply(
  text: string,
): Promise<{ allowed: boolean; text: string; redactions: number; rule: string; message?: string }> {
  const d = privacyDecision(await currentMode(), text);
  if (d.action === "block")
    return {
      allowed: false,
      text,
      redactions: d.total,
      rule: "privacy_block",
      message: privacyBlockMessage(d.found),
    };
  return {
    allowed: true,
    text: d.text,
    redactions: d.action === "redact" ? d.total : 0,
    rule: d.action === "redact" ? "privacy_redacted" : "privacy_pass",
  };
}
/** What would happen to this text. The sample is not stored. */
export async function preview(actor: Actor, text: string) {
  mustViewAi(actor);
  if (text.length > 20_000) return fail(400, "Test with at most 20,000 characters.");
  const mode = await currentMode();
  const d = privacyDecision(mode, text);
  return {
    mode,
    action: d.action,
    found: d.found,
    total: d.total,
    result: d.action === "block" ? null : d.text,
  };
}
export async function report(actor: Actor, days = 30, now = new Date()) {
  mustViewAi(actor);
  const rows = await prisma.a45AiCallLog.aggregate({
    where: {
      createdAt: { gte: new Date(now.getTime() - days * 86_400_000) },
      redactions: { gt: 0 },
    },
    _count: { _all: true },
    _sum: { redactions: true },
  });
  const blocked = await prisma.a45AiDecision.count({
    where: {
      rule: "privacy_block",
      createdAt: { gte: new Date(now.getTime() - days * 86_400_000) },
    },
  });
  return {
    mode: await currentMode(),
    callsWithRedactions: rows._count._all,
    itemsRemoved: rows._sum.redactions ?? 0,
    blocked,
  };
}
