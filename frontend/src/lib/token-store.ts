// B12 IAM-035 — where the sign-in token lives. The access token is kept in memory only (a script injected into a page cannot
// read it from storage, and it is gone when the tab closes). The long-lived credential is an HttpOnly cookie that scripts cannot
// read at all; it is used only to get a fresh access token (POST /api/auth/refresh).
let access: string | null = null;
let pending: Promise<boolean> | null = null;
// The app now draws before the session check returns (a sleeping server can take a minute to answer).
// Route guards wait on this flag instead of redirecting a signed-in person to /login too early.
let sessionReady = false;
const sessionListeners = new Set<() => void>();
export const isSessionReady = (): boolean => sessionReady;
export const subscribeSession = (cb: () => void): (() => void) => {
  sessionListeners.add(cb);
  return () => {
    sessionListeners.delete(cb);
  };
};
export const getToken = (): string | null => access;
export const setToken = (t: string) => {
  access = t;
};
export const clearToken = () => {
  access = null;
  try {
    localStorage.removeItem("kvbdtc_token");
  } catch {
    /* ignore */
  }
};
/** Ask the server for a new access token using the cookie. One request at a time; everyone waiting shares the answer. */
export function refreshToken(): Promise<boolean> {
  pending ??= fetch("/api/auth/refresh", {
    method: "POST",
    headers: { "X-Requested-With": "mau" },
    credentials: "same-origin",
  })
    .then(async (r) => {
      if (!r.ok) return false;
      const j = (await r.json()) as { token?: string };
      if (!j.token) return false;
      access = j.token;
      return true;
    })
    .catch(() => false)
    .finally(() => {
      pending = null;
    });
  return pending;
}
/** Run once at start-up, in the background. A token left in localStorage by an older version is dropped.
 *  Resolves true when a signed-in session was restored. */
export async function restoreSession(): Promise<boolean> {
  try {
    localStorage.removeItem("kvbdtc_token");
  } catch {
    /* ignore */
  }
  const ok = await refreshToken();
  sessionReady = true;
  sessionListeners.forEach((cb) => cb());
  return ok;
}
