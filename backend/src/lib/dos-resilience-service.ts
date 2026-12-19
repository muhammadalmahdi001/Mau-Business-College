// A37 SEC058 — denial-of-service resilience. Server timeouts (headers, request, keep-alive) so slow-loris connections are dropped; a ceiling on concurrent in-flight requests (load shedding with
// 503 + Retry-After instead of falling over); tighter body-size caps on sign-in and recovery endpoints. Defaults: 200 in flight, 20 s headers, 60 s request, 16 KB auth bodies. A real load
// test needs a separate machine and is out of reach in this sandbox, so only the rules and wiring are verified (black).
import type { Server } from "node:http";
import type { NextFunction, Request, Response } from "express";
import { fail, audit } from "./a35-kit.js";
import { bodyLimitBytes, DEFAULT_DOS, dosProblem, shedLoad, type DosCfg } from "./a37-sec-rules.js";
import { ADMIN_ROLES, peek, set } from "./sec-config-core.js";
let inFlight = 0,
  shed = 0,
  slow = 0;
export const config = (): DosCfg => ({ ...DEFAULT_DOS, ...peek<Partial<DosCfg>>("dos", {}) });
export function applyServerLimits(server: Server) {
  const c = config();
  server.headersTimeout = c.headersTimeoutMs;
  server.requestTimeout = c.requestTimeoutMs;
  server.keepAliveTimeout = c.keepAliveTimeoutMs;
}
export function dosMiddleware(req: Request, res: Response, next: NextFunction) {
  const c = config(),
    path = req.originalUrl.split("?")[0];
  const len = Number(req.headers["content-length"] ?? 0);
  if (len > bodyLimitBytes(path, c))
    return res.status(413).json({ message: "That request is too large.", code: "BODY_TOO_LARGE" });
  if (shedLoad(inFlight, c, path)) {
    shed++;
    res.setHeader("Retry-After", "5");
    return res
      .status(503)
      .json({ message: "The server is busy. Try again in a few seconds.", code: "LOAD_SHED" });
  }
  inFlight++;
  const t0 = Date.now();
  let done = false;
  const end = () => {
    if (done) return;
    done = true;
    inFlight--;
    if (Date.now() - t0 > 10_000) slow++;
  };
  res.on("finish", end);
  res.on("close", end);
  next();
}
export async function setConfig(actor: { id: string; role: string }, c: DosCfg, server?: Server) {
  if (!ADMIN_ROLES.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = dosProblem(c);
  if (bad) return fail(400, bad);
  await set("dos", c, actor.id);
  if (server) applyServerLimits(server);
  await audit(actor.id, "SEC_DOS_CONFIG", "SystemSetting", "sec37.dos", c);
  return c;
}
export const status = (actor: { role: string }) =>
  [...ADMIN_ROLES, "AUDITOR"].includes(actor.role)
    ? { config: config(), inFlight, requestsShed: shed, slowRequests: slow }
    : fail(403, "Not allowed.");
