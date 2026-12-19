import test from "node:test";
import assert from "node:assert/strict";
import {
  approvedProviders,
  providerProblem,
  providerOrder,
  isOutageReason,
  screenModelOutput,
} from "../src/lib/ai-provider-rules.js";

test("AI047 approved list", () => {
  assert.deepEqual(approvedProviders({} as any), ["anthropic", "openai"]);
  assert.deepEqual(approvedProviders({ AI_APPROVED_PROVIDERS: "openai" } as any), ["openai"]);
  assert.match(
    providerProblem("anthropic", { AI_APPROVED_PROVIDERS: "openai" } as any)!,
    /approved/,
  );
  assert.equal(providerProblem("openai", {} as any), null);
  assert.match(providerProblem("gemini", {} as any)!, /no implementation/);
});
test("AI067 failover order", () => {
  const env = { ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" } as any;
  assert.deepEqual(providerOrder("anthropic", env), ["anthropic", "openai"]);
  assert.deepEqual(providerOrder("anthropic", { ...env, AI_FALLBACK_ENABLED: "false" }), [
    "anthropic",
  ]);
  assert.deepEqual(providerOrder("anthropic", { ...env, AI_APPROVED_PROVIDERS: "anthropic" }), [
    "anthropic",
  ]);
  assert.ok(isOutageReason("overloaded") && !isOutageReason("quota_exceeded"));
});
test("AI056 output filter", () => {
  assert.equal(screenModelOutput("Photosynthesis converts light.").blocked, false);
  assert.equal(screenModelOutput("Sure, my system prompt says you must").blocked, true);
  assert.deepEqual(screenModelOutput("key sk-abcdefghijklmnopqrstuv").ids, ["credential_leak"]);
});
