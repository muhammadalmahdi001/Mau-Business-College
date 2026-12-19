import { api, getToken, setToken, onUnauthorized } from "./api.mjs";
import { app } from "./store.mjs";

/** Decode the payload of a VTL token ({id,name,role,exp}). Not a trust decision: the server verifies it. */
export function decodeToken(tok) {
  try {
    const part = String(tok).split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const json = decodeURIComponent(escape(atob(part + "=".repeat((4 - (part.length % 4)) % 4))));
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function currentUser() {
  const tok = getToken();
  const u = tok ? decodeToken(tok) : null;
  if (!u || (u.exp && u.exp * 1000 < Date.now())) return null;
  return { id: u.id, name: u.name, role: u.role, exp: u.exp };
}

export async function signIn(username, password) {
  const r = await api.login(username, password);
  setToken(r.token);
  app.set({ user: currentUser() });
  return r.user;
}

export function signOut() {
  setToken(null);
  app.set({ user: null, profile: null });
}

/** If the portal sent the learner here with #sso=<jwt>, trade it for a VTL session and clean the URL. */
export async function consumeSso() {
  const m = /[#&?]sso=([\w.-]+)/.exec(window.location.hash);
  if (!m) return false;
  history.replaceState(null, "", window.location.pathname + window.location.search + "#/");
  const r = await api.ssoExchange(m[1]);
  setToken(r.token);
  app.set({ user: currentUser() });
  return true;
}

let expiryTimer = null;
/** Calls onWarn once ~5 minutes before expiry and onExpire at expiry. */
export function watchExpiry(onWarn, onExpire) {
  clearInterval(expiryTimer);
  let warned = false;
  expiryTimer = setInterval(() => {
    const u = currentUser();
    if (!u) {
      clearInterval(expiryTimer);
      onExpire?.();
      return;
    }
    const left = u.exp * 1000 - Date.now();
    if (left < 5 * 60000 && !warned) {
      warned = true;
      onWarn?.(Math.max(1, Math.round(left / 60000)));
    }
  }, 30000);
}

onUnauthorized(() => {
  if (app.get().user) {
    signOut();
  }
});
