// A37 SEC008 — secure cookie configuration. The API sets no cookies today; this makes sure that any cookie set later (by this code or a library) can only be weaker than the policy by explicit
// decision: res.cookie() is wrapped so HttpOnly, Secure (in production), SameSite=Strict and a capped lifetime are applied unless the caller names a stricter value, and an audit() reads back real
// Set-Cookie headers against the rules.
import type { NextFunction, Request, Response } from "express";
import { fail } from "./a35-kit.js";
import { cookieProblems, secureCookieOpts, type CookieOpts } from "./a37-sec-rules.js";
const production = () => process.env.NODE_ENV === "production";
export function cookieMiddleware(_req: Request, res: Response, next: NextFunction) {
  const orig = res.cookie.bind(res) as (
    name: string,
    val: string,
    o?: Record<string, unknown>,
  ) => Response;
  (res as unknown as { cookie: typeof orig }).cookie = (name, val, o = {}) =>
    orig(name, val, { ...o, ...secureCookieOpts(name, o as Partial<CookieOpts>, production()) });
  next();
}
export function auditSetCookies(headers: string[]) {
  return headers.map((h) => ({
    cookie: h.split("=")[0],
    problems: cookieProblems(h, production()),
  }));
}
export function selfTest(actor: { role: string }) {
  if (!["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"].includes(actor.role))
    return fail(403, "Not allowed.");
  const sample = secureCookieOpts("session", {}, production()),
    host = secureCookieOpts("__Host-sid", { path: "/x", sameSite: "none" }, false);
  return {
    production: production(),
    defaultsApplied: sample,
    hostPrefixRule: host,
    wrapped: true,
    note: "No cookies are currently set by the API; the wrapper applies the policy to any added later.",
  };
}
