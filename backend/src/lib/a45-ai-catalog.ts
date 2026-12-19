// A45 AI — the AI feature keys, read from the gateway's catalogue so the policy services validate against the real list.
// B4 fix: this used to read the catalogue at import time. ai-gateway -> ... -> these services -> this file -> ai-gateway is a cycle,
// so the API crashed on boot ("Cannot access 'AI_FEATURE_CATALOG' before initialization"). The keys are now resolved on first use.
import { AI_FEATURE_CATALOG } from "./ai-gateway.js";

const keys = (): string[] => AI_FEATURE_CATALOG.map((f) => f.key);

/** Read-only array view of the catalogue keys, resolved lazily. */
export const AI_CATALOG_KEYS: string[] = new Proxy([] as string[], {
  get(_t, prop) {
    const arr = keys();
    const v = Reflect.get(arr, prop);
    return typeof v === "function" ? v.bind(arr) : v;
  },
  has: (_t, prop) => Reflect.has(keys(), prop),
  ownKeys: () => Reflect.ownKeys(keys()),
  getOwnPropertyDescriptor: (_t, prop) => Reflect.getOwnPropertyDescriptor(keys(), prop),
});
