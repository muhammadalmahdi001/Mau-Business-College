// A22 (DEV006) — pure rules for the Virtual Lab connection URL an admin may set in the portal. Secrets never go here (env / secret-box only).
export type LabUrlSetting = { baseUrl?: string };

/** Why this URL cannot be saved, or null. Production requires https; credentials and query strings in the URL are refused so a secret cannot leak into settings/audit rows. */
export function labUrlProblem(raw: string, production: boolean): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "Enter a full web address, for example https://lab.example.org.";
  }
  if (u.protocol !== "https:" && u.protocol !== "http:")
    return "The address must start with https:// (or http:// outside production).";
  if (production && u.protocol !== "https:") return "Production must use https://.";
  if (u.username || u.password)
    return "Do not put a username or password in the address — secrets are set on the server.";
  if (u.search || u.hash)
    return "Remove the ?query or #fragment from the address; the portal adds its own paths.";
  return null;
}

/** The URL events are sent to: the admin-saved setting wins, otherwise the VBL_INTEGRATION_URL environment variable. */
export function resolveLabUrl(
  setting: LabUrlSetting | undefined,
  envUrl: string | undefined,
): { url: string | null; source: "setting" | "env" | "none" } {
  const s = setting?.baseUrl?.trim();
  if (s) return { url: s.replace(/\/+$/, ""), source: "setting" };
  const e = envUrl?.trim();
  if (e) return { url: e.replace(/\/+$/, ""), source: "env" };
  return { url: null, source: "none" };
}
