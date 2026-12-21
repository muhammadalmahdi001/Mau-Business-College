import { poe } from "../api/poeClient";
export interface Session {
  token: string;
  actor: { id: string; roles: string[] };
  expiresAt: string;
}
const KEY = "poe.session";
const safe = <T>(f: () => T, d: T): T => {
  try {
    return f();
  } catch {
    return d;
  }
};
export function loadSession(): Session | null {
  const s = safe(() => sessionStorage.getItem(KEY), null);
  if (!s) return null;
  try {
    const v = JSON.parse(s) as Session;
    if (Date.parse(v.expiresAt) < Date.now()) {
      clearSession();
      return null;
    }
    return v;
  } catch {
    return null;
  }
}
export function applySession(s: Session | null) {
  poe.setHeaders(s ? () => ({ Authorization: `Bearer ${s.token}` }) : undefined);
}
export function saveSession(s: Session) {
  safe(() => sessionStorage.setItem(KEY, JSON.stringify(s)), undefined);
  applySession(s);
}
export function clearSession() {
  safe(() => sessionStorage.removeItem(KEY), undefined);
  applySession(null);
}
export async function login(username: string, password: string, otp?: string): Promise<Session> {
  const res = await fetch(`${poe.baseUrl}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password, otp: otp || undefined }),
  });
  const b = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e: any = new Error(b.message ?? "Sign-in failed");
    e.mfaRequired = !!b.mfaRequired;
    throw e;
  }
  const s: Session = { token: b.token, actor: b.actor, expiresAt: b.expiresAt };
  saveSession(s);
  return s;
}

/** Where "Sign in with the main portal" starts (null when the server has no portal configured). */
export async function ssoStartUrl(): Promise<string | null> {
  try {
    const r = await fetch(`${poe.baseUrl}/auth/sso/config`);
    const b = await r.json();
    return r.ok && b.enabled ? String(b.startUrl) : null;
  } catch {
    return null;
  }
}
/** Reads the result of a portal sign-in from the address (#sso=... or #sso_error=...) and removes it from the address bar. */
export async function finishSso(): Promise<{ session?: Session; error?: string } | null> {
  const h = location.hash;
  const m = /^#(sso|sso_error)=(.*)$/.exec(h);
  if (!m) return null;
  safe(() => history.replaceState(null, "", location.pathname + location.search), undefined);
  if (m[1] === "sso_error") return { error: decodeURIComponent(m[2].replace(/\+/g, " ")) };
  try {
    const t = JSON.parse(atob(m[2].replace(/-/g, "+").replace(/_/g, "/")));
    const me = await fetch(`${poe.baseUrl}/me`, { headers: { Authorization: `Bearer ${t.token}` } });
    if (!me.ok) throw new Error();
    const s: Session = { token: t.token, actor: (await me.json()).actor, expiresAt: t.expiresAt };
    saveSession(s);
    return { session: s };
  } catch {
    return { error: "Sign-in through the main portal could not be completed." };
  }
}
