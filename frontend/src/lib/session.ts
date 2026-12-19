// Pure session helpers (no React/DOM imports so they can be unit-tested from the backend suite).
/** A4 (IAM020) — read the JWT's exp claim client-side so an expired session is caught before any request is made. */
export function tokenExpired(token: string | null, nowMs: number = Date.now()): boolean {
  if (!token) return true;
  try {
    const part = token.split(".")[1];
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const exp = (JSON.parse(json) as { exp?: number }).exp;
    return typeof exp === "number" && exp * 1000 <= nowMs;
  } catch {
    return true;
  }
}
