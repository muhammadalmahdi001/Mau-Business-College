import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { apiFetch } from "./api";
import { A11Y_EVENT } from "./accessibility";

// LMS025 — a single place to read the student's low-bandwidth preference
// (see StudentAccessibility.tsx) without threading a prop through every
// media-rendering component. Cached at module level like whoAmICache in
// api.ts, since it rarely changes mid-session.
let cache: boolean | null = null;
let inFlight: Promise<boolean> | null = null;

async function fetchLowBandwidth(): Promise<boolean> {
  if (cache !== null) return cache;
  if (!inFlight) {
    inFlight = apiFetch<{ lowBandwidthMode?: boolean }>("/accessibility/preferences")
      .then((p) => {
        cache = Boolean(p.lowBandwidthMode);
        return cache;
      })
      .catch(() => false);
  }
  return inFlight;
}

// A30 MOB020 — limited-data mode is the student's own setting OR the device's data-saver / slow connection.
// The rule lives in public/sw-rules.js so the worker and the tests share it.
type Conn = {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (t: string, f: () => void) => void;
  removeEventListener?: (t: string, f: () => void) => void;
};
function connection(): Conn | undefined {
  return (navigator as unknown as { connection?: Conn }).connection;
}
function limitedNow(pref: boolean): boolean {
  const c = connection();
  if (pref) return true;
  return !!c && (c.saveData === true || c.effectiveType === "slow-2g" || c.effectiveType === "2g");
}
/** Device-level data saver / slow link, readable outside the provider (polling loops in the portal shell). */
export function dataSaverOn(): boolean {
  return limitedNow(false);
}
export function pollEvery(baseMs: number, limited: boolean): number {
  return limited ? baseMs * 4 : baseMs;
}

const LowBandwidthContext = createContext(false);

export function LowBandwidthProvider({ children }: { children: ReactNode }) {
  const [pref, setPref] = useState(false);
  const [enabled, setEnabled] = useState(() => limitedNow(false));
  useEffect(() => {
    fetchLowBandwidth().then((p) => {
      setPref(p);
      setEnabled(limitedNow(p));
    });
    // A10 — saving the setting takes effect at once instead of after a reload
    const onChange = (e: Event) => {
      cache = Boolean((e as CustomEvent).detail?.lowBandwidthMode);
      setPref(cache);
      setEnabled(limitedNow(cache));
    };
    window.addEventListener(A11Y_EVENT, onChange);
    const c = connection();
    const onConn = () => setEnabled(limitedNow(cache ?? false));
    c?.addEventListener?.("change", onConn);
    return () => {
      window.removeEventListener(A11Y_EVENT, onChange);
      c?.removeEventListener?.("change", onConn);
    };
  }, []);
  void pref;
  return <LowBandwidthContext.Provider value={enabled}>{children}</LowBandwidthContext.Provider>;
}

export function useLowBandwidth(): boolean {
  return useContext(LowBandwidthContext);
}
