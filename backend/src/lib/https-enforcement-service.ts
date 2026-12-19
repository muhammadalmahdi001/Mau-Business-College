// A37 SEC001 — encrypted communication. When switched on (setting sec37.https; also on by default when NODE_ENV=production and FORCE_HTTPS is not "false") plain-HTTP requests are redirected
// to HTTPS (308 for GET/HEAD, 426 for anything that carries a body) using the proxy's X-Forwarded-Proto, never an attacker-chosen Host, and every response carries Strict-Transport-Security.
// transportReport() lets an administrator see what the server believes about the current connection.
import type { NextFunction, Request, Response } from "express";
import { fail, audit } from "./a35-kit.js";
import { hstsHeader, hstsProblem, httpsDecision } from "./a37-sec-rules.js";
import { ADMIN_ROLES, peek, set } from "./sec-config-core.js";
export type HttpsCfg = {
  enabled: boolean;
  hstsDays: number;
  subdomains: boolean;
  preload: boolean;
};
const envDefault = (): boolean =>
  process.env.NODE_ENV === "production" && process.env.FORCE_HTTPS !== "false";
export const config = (): HttpsCfg =>
  peek<HttpsCfg>("https", {
    enabled: envDefault(),
    hstsDays: 365,
    subdomains: true,
    preload: false,
  });
export function httpsMiddleware(req: Request, res: Response, next: NextFunction) {
  const c = config();
  const d = httpsDecision({
    enabled: c.enabled,
    proto: (req.headers["x-forwarded-proto"] as string | undefined) ?? req.protocol,
    host: req.headers.host,
    method: req.method,
    path: req.path,
  });
  if (d.action === "refuse") return res.status(400).json({ message: "Bad request." });
  if (d.action === "redirect") {
    res.setHeader("Location", d.location);
    return res.status(d.status).json({ message: "Use HTTPS." });
  }
  if (c.enabled)
    res.setHeader("Strict-Transport-Security", hstsHeader(c.hstsDays, c.subdomains, c.preload));
  next();
}
export async function setConfig(actor: { id: string; role: string }, c: HttpsCfg) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = hstsProblem(c.hstsDays, c.subdomains, c.preload);
  if (bad) return fail(400, bad);
  await set("https", c, actor.id);
  await audit(actor.id, "SEC_HTTPS_CONFIG", "SystemSetting", "sec37.https", c);
  return c;
}
export function transportReport(req: Request, actor: { role: string }) {
  if (![...ADMIN_ROLES, "AUDITOR"].includes(actor.role)) return fail(403, "Not allowed.");
  const c = config();
  const proto = (req.headers["x-forwarded-proto"] as string | undefined) ?? req.protocol;
  return {
    config: c,
    seenProtocol: proto,
    secureConnection: proto.split(",")[0].trim() === "https",
    trustProxy: req.app.get("trust proxy") ?? false,
    hstsHeader: c.enabled ? hstsHeader(c.hstsDays, c.subdomains, c.preload) : null,
    hint: !c.enabled
      ? "HTTPS redirect is off."
      : req.app.get("trust proxy")
        ? "OK"
        : "Set TRUST_PROXY so the server can read X-Forwarded-Proto behind your proxy.",
  };
}
