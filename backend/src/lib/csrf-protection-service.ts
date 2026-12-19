// A37 SEC006 — cross-site request forgery protection. The API authenticates with a bearer token in a header (not an ambient cookie), so classic CSRF does not apply to it; this adds the belt
// and braces the standard recommends: every state-changing request that carries an Origin/Referer must come from an allowed origin, a cross-site fetch without a bearer token is refused, and a
// cookie-only change with no Origin is refused. Allowed origins = FRONTEND_ORIGIN. Switch: sec37.csrf (default off). Refusals are counted for the report.
import type { NextFunction, Request, Response } from "express";
import { fail, audit } from "./a35-kit.js";
import { csrfDecision } from "./a37-sec-rules.js";
import { ADMIN_ROLES, peek, set } from "./sec-config-core.js";
let blocked: { at: number; reason: string; path: string }[] = [];
const allowed = () =>
  (process.env.FRONTEND_ORIGIN ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
export const enabled = () => peek<boolean>("csrf", false);
export function csrfMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!enabled()) return next();
  const d = csrfDecision({
    method: req.method,
    origin: req.headers.origin,
    referer: req.headers.referer,
    secFetchSite: req.headers["sec-fetch-site"] as string | undefined,
    hasBearer: !!req.headers.authorization?.startsWith("Bearer "),
    hasCookie: !!req.headers.cookie,
    allowedOrigins: allowed(),
    host: req.headers.host,
  });
  if (d.allow) return next();
  blocked.push({ at: Date.now(), reason: d.reason, path: req.path });
  if (blocked.length > 200) blocked = blocked.slice(-200);
  return res
    .status(403)
    .json({
      message: "This request was blocked because it did not come from this application.",
      code: "CSRF_BLOCKED",
    });
}
export async function setEnabled(actor: { id: string; role: string }, on: boolean) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  await set("csrf", on, actor.id);
  await audit(actor.id, "SEC_CSRF_SWITCH", "SystemSetting", "sec37.csrf", { on });
  return { on };
}
export const report = (actor: { role: string }) =>
  [...ADMIN_ROLES, "AUDITOR"].includes(actor.role)
    ? {
        enabled: enabled(),
        allowedOrigins: allowed(),
        blockedRecently: blocked.slice(-50).reverse(),
        note: "Bearer-token API: tokens are not sent automatically by browsers, so forged cross-site requests carry no credentials.",
      }
    : fail(403, "Not allowed.");
