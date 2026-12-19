// B12 IAM-035 — where the sign-in token lives. The access token is kept in memory only (a script injected into a page cannot
// read it from storage, and it is gone when the tab closes). The long-lived credential is an HttpOnly cookie that scripts cannot
// read at all; it is used only to get a fresh access token (POST /api/auth/refresh).
let access: string | null = null;
let pending: Promise<boolean> | null = null;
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
/** Run once before the app draws. A token left in localStorage by an older version is dropped. */
export async function restoreSession() {
  try {
    localStorage.removeItem("kvbdtc_token");
  } catch {
    /* ignore */
  }
  await refreshToken();
}
