// A44 MOB025-030 — browser/phone side of the mobile safeguards: device registration, WebCrypto local encryption keyed from a server salt, remote-wipe check, offline expiry guard, offline assessment guard, feature probe, and privacy-safe usage counters.
/** Loaded on first use so the pure helpers in this file also run outside the bundler. */
const apiFetch = async <T>(path: string, init?: RequestInit): Promise<T> =>
  (await import("./api")).apiFetch<T>(path, init);

const BASE = "/api/registry-mob44";
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/* ---------- MOB025 device registration ---------- */
export function deviceId(store: Pick<Storage, "getItem" | "setItem"> = localStorage): string {
  let id = store.getItem("a44.deviceId");
  if (!id) {
    id = "web-" + b64(crypto.getRandomValues(new Uint8Array(18))).replace(/[^A-Za-z0-9]/g, "x");
    store.setItem("a44.deviceId", id);
  }
  return id;
}
/** Native shells pass real root/jailbreak flags; in a plain browser only signs we can see honestly are reported. */
export function browserIntegrityFlags(nav: { webdriver?: boolean } = navigator as never): string[] {
  return nav.webdriver ? ["emulator"] : [];
}
export async function registerDevice(
  platform: "android" | "ios" | "web",
  appVersion?: string,
  extraFlags: string[] = [],
) {
  const flags = [...new Set([...browserIntegrityFlags(), ...extraFlags])];
  const r = await apiFetch<{
    action: "allow" | "restrict" | "block";
    lockTimeoutSec: number;
    limits: Record<string, boolean>;
    reasons: string[];
  }>(`${BASE}/devices`, {
    method: "POST",
    body: JSON.stringify({ deviceId: deviceId(), platform, appVersion, flags }),
  });
  return r;
}
/** Locks the UI after `seconds` without a touch, key or pointer event. Returns a stop function. */
export function startIdleLock(
  seconds: number,
  onLock: () => void,
  target: Pick<Window, "addEventListener" | "removeEventListener"> = window,
): () => void {
  let t: ReturnType<typeof setTimeout>;
  const reset = () => {
    clearTimeout(t);
    t = setTimeout(onLock, seconds * 1000);
  };
  const evs = ["pointerdown", "keydown", "touchstart", "scroll"];
  evs.forEach((e) => target.addEventListener(e, reset, { passive: true } as never));
  reset();
  return () => {
    clearTimeout(t);
    evs.forEach((e) => target.removeEventListener(e, reset));
  };
}

/* ---------- MOB026 local data protection ---------- */
export async function deriveLocalKey(
  secret: string,
  saltB64: string,
  iterations = 310_000,
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: unb64(saltB64), iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
export async function encryptJson(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(JSON.stringify(value)),
    ),
  );
  return `${b64(iv)}.${b64(ct)}`;
}
export async function decryptJson<T = unknown>(key: CryptoKey, sealed: string): Promise<T> {
  const [iv, ct] = sealed.split(".");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(ct));
  return JSON.parse(new TextDecoder().decode(pt)) as T;
}
export async function fetchKeyMaterial() {
  return apiFetch<{ kdf: { iterations: number }; salt: string }>(
    `${BASE}/devices/${encodeURIComponent(deviceId())}/key-material`,
  );
}
/** Erases everything this app stored locally. */
export async function wipeLocalData(): Promise<void> {
  try {
    const dbs =
      (await (
        indexedDB as unknown as { databases?: () => Promise<{ name?: string }[]> }
      ).databases?.()) ?? [];
    await Promise.all(
      dbs.map(
        (d) =>
          new Promise<void>((res) => {
            if (!d.name) return res();
            const q = indexedDB.deleteDatabase(d.name);
            q.onsuccess = q.onerror = q.onblocked = () => res();
          }),
      ),
    );
  } catch {
    /* best effort */
  }
  try {
    for (const k of await caches.keys()) await caches.delete(k);
  } catch {
    /* best effort */
  }
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith("a44.") || k.startsWith("offline.") || k.startsWith("draft."))
      .forEach((k) => localStorage.removeItem(k));
    sessionStorage.clear();
  } catch {
    /* best effort */
  }
}
/** Call at start-up: if an administrator or the owner asked for a wipe, erase and confirm. */
export async function checkWipeOnStart(): Promise<boolean> {
  const id = encodeURIComponent(deviceId());
  const r = await apiFetch<{ wipe: boolean }>(`${BASE}/devices/${id}/wipe-check`);
  if (!r.wipe) return false;
  await wipeLocalData();
  await apiFetch(`${BASE}/devices/${id}/wipe-confirm`, { method: "POST" });
  return true;
}

/* ---------- MOB027/028 offline guards (same numbers as the server rules) ---------- */
export const EXPIRY_DAYS: Record<string, number> = {
  lesson: 30,
  resource: 30,
  quiz: 3,
  assignment: 7,
};
export function offlineExpiry(
  kind: string,
  downloadedAt: number,
  now = Date.now(),
): "valid" | "expiring_soon" | "expired" {
  const left = (downloadedAt + (EXPIRY_DAYS[kind] ?? 14) * 86_400_000 - now) / 3_600_000;
  return left <= 0 ? "expired" : left <= 48 ? "expiring_soon" : "valid";
}
export const canOpenOffline = (kind: string, downloadedAt: number, online: boolean) =>
  online || offlineExpiry(kind, downloadedAt) !== "expired";
export function offlineAssessmentAllowed(
  type: string,
  proctored: boolean,
): { allowed: boolean; reason: string } {
  if (proctored) return { allowed: false, reason: "Proctored assessments need a live connection." };
  if (type === "FORMATIVE_QUIZ")
    return { allowed: true, reason: "Practice quiz: answers sync when you reconnect." };
  return { allowed: false, reason: "This assessment must be taken online." };
}
export async function checkOfflineSync(
  assessmentId: string,
  startedAt: Date,
  finishedAt: Date,
  attemptsUsed: number,
) {
  return apiFetch<{ accepted: boolean; attemptsLeft: number }>(
    `${BASE}/assessments/${assessmentId}/offline-sync-check`,
    {
      method: "POST",
      body: JSON.stringify({
        startedAt: startedAt.toISOString(),
        finishedAt: finishedAt.toISOString(),
        attemptsUsed,
      }),
    },
  );
}

/* ---------- MOB029 feature probe ---------- */
export function probeFeatures(w: Window & typeof globalThis = window): Record<string, boolean> {
  const css = (w as { CSS?: { supports?: (a: string, b?: string) => boolean } }).CSS;
  return {
    serviceWorker: "serviceWorker" in w.navigator,
    indexedDB: "indexedDB" in w,
    fetch: "fetch" in w,
    cryptoSubtle: !!w.crypto?.subtle,
    localStorage: (() => {
      try {
        w.localStorage.setItem("a44.t", "1");
        w.localStorage.removeItem("a44.t");
        return true;
      } catch {
        return false;
      }
    })(),
    cssGrid: !!css?.supports?.("display", "grid"),
    intersectionObserver: "IntersectionObserver" in w,
    webShare: "share" in w.navigator,
    mediaDevices: !!w.navigator.mediaDevices,
    notifications: "Notification" in w,
    backgroundSync: "SyncManager" in w,
    wakeLock: "wakeLock" in w.navigator,
    clipboard: !!w.navigator.clipboard,
  };
}
export async function submitCompatibilityProbe() {
  if (localStorage.getItem("a44.probed") === "1") return null;
  const r = await fetch(`${BASE}/compatibility/probe`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ features: probeFeatures() }),
  });
  if (r.ok) localStorage.setItem("a44.probed", "1");
  return r.ok ? ((await r.json()) as { verdict: string; reasons: string[] }) : null;
}

/* ---------- MOB030 privacy-safe analytics ---------- */
export const analyticsOptedOut = () =>
  navigator.doNotTrack === "1" || localStorage.getItem("a44.analytics") === "off";
export const setAnalyticsOptOut = (off: boolean) =>
  localStorage.setItem("a44.analytics", off ? "off" : "on");
export function track(event: string, platform: "android" | "ios" | "web" = "web", screen = "all") {
  if (analyticsOptedOut()) return;
  try {
    void fetch(`${BASE}/analytics/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, platform, screen }),
      keepalive: true,
    });
  } catch {
    /* analytics never breaks the app */
  }
}
