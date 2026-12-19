// A44 MOB026/027/028 — the parts of the phone-side module that run in Node: WebCrypto key derivation and encryption, offline expiry and the offline assessment guard.
import test from "node:test";
import assert from "node:assert/strict";
for (const [k, v] of Object.entries({
  window: globalThis,
  localStorage: { getItem: () => null, setItem: () => undefined },
  navigator: { webdriver: false },
}))
  Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
const C = await import("../../frontend/src/lib/a44-client");
const salt = Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(16))).toString("base64");
test("local encryption round-trips and rejects the wrong key", async () => {
  const key = await C.deriveLocalKey("1234", salt, 1000);
  const sealed = await C.encryptJson(key, { lesson: "hello", n: 3 });
  assert.ok(!sealed.includes("hello"));
  assert.deepEqual(await C.decryptJson(key, sealed), { lesson: "hello", n: 3 });
  const other = await C.deriveLocalKey("9999", salt, 1000);
  await assert.rejects(() => C.decryptJson(other, sealed));
  assert.notEqual(await C.encryptJson(key, "x"), await C.encryptJson(key, "x"));
  const sameKey = await C.deriveLocalKey("1234", salt, 1000);
  assert.deepEqual(await C.decryptJson(sameKey, sealed), { lesson: "hello", n: 3 });
});
test("offline expiry guard mirrors the server numbers", () => {
  const t = Date.parse("2026-01-01T00:00:00Z");
  assert.equal(C.offlineExpiry("quiz", t, t + 43_200_000), "valid");
  assert.equal(C.offlineExpiry("quiz", t, t + 2.5 * 86_400_000), "expiring_soon");
  assert.equal(C.offlineExpiry("quiz", t, t + 4 * 86_400_000), "expired");
  assert.equal(C.canOpenOffline("quiz", t, false), false);
  assert.equal(C.canOpenOffline("quiz", t, true), true);
});
test("offline assessment guard", () => {
  assert.equal(C.offlineAssessmentAllowed("FORMATIVE_QUIZ", false).allowed, true);
  assert.equal(C.offlineAssessmentAllowed("FINAL_EXAM", false).allowed, false);
  assert.equal(C.offlineAssessmentAllowed("FORMATIVE_QUIZ", true).allowed, false);
});
test("integrity flags and the idle lock", async () => {
  assert.deepEqual(C.browserIntegrityFlags({ webdriver: true }), ["emulator"]);
  assert.deepEqual(C.browserIntegrityFlags({}), []);
  const handlers = new Map<string, () => void>();
  let locked = 0;
  const stop = C.startIdleLock(0.02, () => locked++, {
    addEventListener: (e: string, f: never) => handlers.set(e, f),
    removeEventListener: (e: string) => handlers.delete(e),
  } as never);
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(locked, 1);
  handlers.get("keydown")?.();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(locked, 2);
  stop();
  assert.equal(handlers.size, 0);
});
