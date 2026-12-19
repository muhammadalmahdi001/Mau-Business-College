import { test } from "node:test";
import assert from "node:assert/strict";
import { providerStatus } from "../src/lib/ai-provider-rules";

test("status reports key presence, never the key", () => {
  const s = providerStatus({
    AI_PROVIDER: "anthropic",
    ANTHROPIC_API_KEY: "sk-secret",
    AI_APPROVED_PROVIDERS: "anthropic,openai",
  } as any);
  assert.equal(s.providers.find((p) => p.provider === "anthropic")!.keyConfigured, true);
  assert.equal(s.providers.find((p) => p.provider === "openai")!.keyConfigured, false);
  assert.ok(!JSON.stringify(s).includes("sk-secret"));
});
test("unapproved provider flagged, failover off honoured", () => {
  const s = providerStatus({
    AI_PROVIDER: "anthropic",
    AI_APPROVED_PROVIDERS: "anthropic",
    AI_FALLBACK_ENABLED: "false",
    OPENAI_API_KEY: "x",
  } as any);
  const o = s.providers.find((p) => p.provider === "openai")!;
  assert.equal(o.approved, false);
  assert.equal(o.inFailoverOrder, false);
  assert.ok(o.problem);
  assert.equal(s.fallbackEnabled, false);
});
