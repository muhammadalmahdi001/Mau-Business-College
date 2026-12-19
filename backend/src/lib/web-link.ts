// A9 — the only web-link rule for user-supplied addresses that end up in an <a href>. No dependencies.
export const LINK_MAX = 2000;

/** Returns the normalised address when it is a plain web link (http or https, with a host), otherwise null. */
export function safeWebLink(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim();
  if (!text || text.length > LINK_MAX) return null;
  try {
    const u = new URL(text);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname || u.username || u.password) return null;
    return u.toString();
  } catch {
    return null;
  }
}
