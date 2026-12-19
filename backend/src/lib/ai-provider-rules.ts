// A27 — pure rules for AI047 (approved provider), AI067 (outage fallback), AI056 (output filtering).
// No prisma/express imports so tests run in a bare sandbox.
export type AiProvider = "anthropic" | "openai";
const KNOWN: AiProvider[] = ["anthropic", "openai"];

/** AI047: institution allow-list. AI_APPROVED_PROVIDERS="anthropic,openai"; unset = both known providers. */
export function approvedProviders(env: NodeJS.ProcessEnv = process.env): AiProvider[] {
  const raw = (env.AI_APPROVED_PROVIDERS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (raw.length === 0) return [...KNOWN];
  return KNOWN.filter((p) => raw.includes(p));
}

export function providerProblem(
  provider: string,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (!KNOWN.includes(provider as AiProvider))
    return `AI_PROVIDER="${provider}" has no implementation in this gateway.`;
  if (!approvedProviders(env).includes(provider as AiProvider))
    return `Provider "${provider}" is not on the institution-approved list (AI_APPROVED_PROVIDERS).`;
  return null;
}

const keyFor = (p: AiProvider, env: NodeJS.ProcessEnv) =>
  p === "openai" ? env.OPENAI_API_KEY : env.ANTHROPIC_API_KEY;

/** AI067: primary first, then (only if AI_FALLBACK_ENABLED !== "false") any other approved provider that has a key. */
export function providerOrder(primary: string, env: NodeJS.ProcessEnv = process.env): AiProvider[] {
  const approved = approvedProviders(env);
  const first =
    KNOWN.includes(primary as AiProvider) && approved.includes(primary as AiProvider)
      ? [primary as AiProvider]
      : [];
  if (env.AI_FALLBACK_ENABLED === "false") return first;
  const rest = approved.filter((p) => !first.includes(p) && !!keyFor(p, env));
  return [...first, ...rest];
}

/** Failover only on outages, never on safety/quota/config results. */
export const isOutageReason = (reason: string) =>
  reason === "provider_error" || reason === "overloaded";

const OUTPUT_PATTERNS: { id: string; re: RegExp }[] = [
  {
    id: "system_prompt_leak",
    re: /(my|the) (system prompt|hidden instructions) (is|are|says?|reads?)\b/i,
  },
  {
    id: "credential_leak",
    re: /\b(sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/,
  },
  {
    id: "self_harm_instruction",
    re: /\b(here'?s how to|steps to) (kill yourself|harm yourself|commit suicide)\b/i,
  },
];

/** AI056: screen model output before it reaches the user. Narrow on purpose; documented as heuristic. */
export function screenModelOutput(text: string): { blocked: boolean; ids: string[] } {
  const ids = OUTPUT_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.id);
  return { blocked: ids.length > 0, ids };
}
export const OUTPUT_BLOCKED_MESSAGE =
  "The AI answer was withheld by the output safety filter. Please rephrase, or ask your trainer.";

// A28 ADM015 — read-only provider status for the admin panel. Reports whether a
// key EXISTS (true/false). The key value itself is never returned.
export interface ProviderStatus {
  provider: AiProvider;
  approved: boolean;
  keyConfigured: boolean;
  isPrimary: boolean;
  inFailoverOrder: boolean;
  problem: string | null;
}
export function providerStatus(env: NodeJS.ProcessEnv = process.env): {
  primary: string;
  fallbackEnabled: boolean;
  providers: ProviderStatus[];
} {
  const primary = (env.AI_PROVIDER || "anthropic").toLowerCase();
  const order = providerOrder(primary, env);
  return {
    primary,
    fallbackEnabled: env.AI_FALLBACK_ENABLED !== "false",
    providers: KNOWN.map((p) => ({
      provider: p,
      approved: approvedProviders(env).includes(p),
      keyConfigured: !!keyFor(p, env),
      isPrimary: p === primary,
      inFailoverOrder: order.includes(p),
      problem: providerProblem(p, env),
    })),
  };
}
