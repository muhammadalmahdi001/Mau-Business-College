import { forget } from "./offline.js";

// FE-AUTH-07. The token is "<base64 json>.<signature>"; the browser only reads the expiry to decide when to swap it for a fresh one (the server still checks it).
export function tokenExpiry(token) {
  try {
    const j = JSON.parse(atob(String(token).split(".")[0]));
    return Number.isFinite(j.exp) ? j.exp : null;
  } catch {
    return null;
  }
}
// True when the token expires within `marginSec` (default 15 minutes) and has not already expired.
export function needsRefresh(token, nowSec = Math.floor(Date.now() / 1000), marginSec = 900) {
  const exp = tokenExpiry(token);
  return exp !== null && exp - nowSec <= marginSec && exp > nowSec;
}

// Session state: who is signed in and which company is open. No DOM here, so it can be tested with a fake api.
export function createSession(api) {
  const s = {
    me: null,
    companies: new Map(),
    list: null,
    listAt: 0,
    async load() {
      if (!api.getToken()) {
        s.me = null;
        return null;
      }
      try {
        s.me = await api.get("/auth/me");
      } catch (e) {
        api.setToken(null);
        s.me = null;
        if (e.status !== 401) throw e;
      }
      return s.me;
    },
    async signIn(email, password, code) {
      const res = await api.post(
        "/auth/login",
        code ? { email, password, code } : { email, password },
      );
      api.setToken(res.token);
      s.companies.clear();
      s.list = null;
      await s.load();
      return { limited: !!(res.limited || s.me?.limited) };
    },
    async signOut(redirect = true) {
      try {
        if (api.getToken()) await api.post("/auth/logout");
      } catch {
        /* the token may already be dead */
      }
      api.setToken(null);
      s.me = null;
      s.companies.clear();
      s.list = null;
      if (typeof sessionStorage !== "undefined") forget(sessionStorage); // FE-FND-26: saved copies of screens go with the session
      if (redirect && typeof location !== "undefined") location.hash = "#/login";
    },
    // Swap the token for a fresh one when it is close to expiry. The old session is revoked by the server, so the new token is stored at once.
    async refreshIfNeeded(nowSec) {
      const t = api.getToken();
      if (!t || !needsRefresh(t, nowSec)) return false;
      try {
        const r = await api.post("/auth/refresh");
        if (r?.token) {
          api.setToken(r.token);
          return true;
        }
      } catch {
        /* a 401 is handled by the api client's expiry handler */
      }
      return false;
    },
    // Short-lived list for the top-bar company switcher (FE-CO-08).
    async companyList(nowMs = Date.now()) {
      if (!s.list || nowMs - s.listAt > 60000) {
        try {
          s.list = (await api.get("/companies", { limit: 100 })).items || [];
        } catch {
          s.list = s.list || [];
        }
        s.listAt = nowMs;
      }
      return s.list;
    },
    async company(id) {
      if (!s.companies.has(id))
        s.companies.set(id, await api.get(`/companies/${encodeURIComponent(id)}`));
      return s.companies.get(id);
    },
  };
  return s;
}
