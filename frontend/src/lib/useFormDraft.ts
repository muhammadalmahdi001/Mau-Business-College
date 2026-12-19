// A40 UX022 — keeps a half-written form in sessionStorage so a reload, an expired session or an accidental back does not lose it. Per form and per person, expires after 24 hours, never stores passwords, PINs, tokens or ID numbers (the same rules as backend form-draft-service). `restore()` once on mount, `save(values)` on change, `clear()` after a successful submit.
import { useCallback, useRef } from "react";
import { getToken } from "./token-store";
const SENSITIVE = /pass(word)?|pin|secret|token|otp|card|cvv|national.?id|id.?number/i,
  TTL_MS = 24 * 3_600_000;
const who = () => {
  try {
    return (getToken() ?? "anon").slice(-12);
  } catch {
    return "anon";
  }
};
export function useFormDraft<T extends Record<string, unknown>>(form: string) {
  const key = useRef(`kv-draft:${form.replace(/[^\w-]/g, "")}:${who()}`);
  const restore = useCallback((): Partial<T> | null => {
    try {
      const raw = sessionStorage.getItem(key.current);
      if (!raw) return null;
      const d = JSON.parse(raw) as { at: number; v: Partial<T> };
      if (Date.now() - d.at > TTL_MS) {
        sessionStorage.removeItem(key.current);
        return null;
      }
      return d.v;
    } catch {
      return null;
    }
  }, []);
  const save = useCallback((values: T) => {
    try {
      const safe = Object.fromEntries(
        Object.entries(values).filter(([k, v]) => !SENSITIVE.test(k) && v !== "" && v != null),
      );
      if (Object.keys(safe).length === 0) sessionStorage.removeItem(key.current);
      else sessionStorage.setItem(key.current, JSON.stringify({ at: Date.now(), v: safe }));
    } catch {
      /* storage unavailable */
    }
  }, []);
  const clear = useCallback(() => {
    try {
      sessionStorage.removeItem(key.current);
    } catch {
      /* ignore */
    }
  }, []);
  return { restore, save, clear };
}
