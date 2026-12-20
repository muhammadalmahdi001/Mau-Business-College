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
