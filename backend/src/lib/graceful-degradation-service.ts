// A39 PERF027 — graceful degradation. Three levels: normal; degraded (optional work such as AI, reports, exports and analytics answers 503 + Retry-After); essential only (everything except sign-in, assessments, attendance and administration is shed). An administrator can set the level by hand with a reason, or leave it on automatic: the sweep reads event-loop lag, heap use, in-flight requests and the queue backlog and moves the level itself, but never lowers a level an administrator set. degradeMiddleware enforces the level; learners see a plain message instead of a time-out.
import type { NextFunction, Request, Response } from "express";
import { audit, fail } from "./a35-kit.js";
import { autoLevel, degradeDecision, type DegradeLevel, DEGRADE_LEVELS } from "./a39-perf-rules.js";
import { sample } from "./resource-exhaustion-service.js";
import { measure } from "./queue-backlog-service.js";
let manual: { level: DegradeLevel; reason: string; by: string; at: Date } | null = null,
  auto: DegradeLevel = "normal",
  inFlight = 0;
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export const effectiveLevel = (): DegradeLevel =>
  manual
    ? DEGRADE_LEVELS.indexOf(manual.level) >= DEGRADE_LEVELS.indexOf(auto)
      ? manual.level
      : auto
    : auto;
export function degradeMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!req.path.startsWith("/api/")) return next();
  const d = degradeDecision(effectiveLevel(), req.method, req.path);
  if (d.shed) {
    res.setHeader("Retry-After", String(d.retryAfterSeconds));
    return res
      .status(503)
      .json({
        message:
          "The system is under heavy load, so this feature is paused for a few minutes. Your work elsewhere is not affected.",
        code: "DEGRADED",
        retryAfterSeconds: d.retryAfterSeconds,
      });
  }
  inFlight++;
  let done = false;
  const end = () => {
    if (!done) {
      done = true;
      inFlight--;
    }
  };
  res.on("finish", end);
  res.on("close", end);
  next();
}
export async function setManual(
  actor: { id: string; role: string },
  level: string,
  reason: string,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!(DEGRADE_LEVELS as readonly string[]).includes(level))
    return fail(400, `Level is ${DEGRADE_LEVELS.join(", ")}.`);
  if (level !== "normal" && reason.trim().length < 5) return fail(400, "Say why.");
  manual =
    level === "normal"
      ? null
      : { level: level as DegradeLevel, reason: reason.trim(), by: actor.id, at: new Date() };
  await audit(actor.id, "DEGRADE_LEVEL_SET", "System", "degradation", { level, reason });
  return status(actor);
}
export const status = (actor: { role: string }) =>
  ADMINS.includes(actor.role) || ["AUDITOR", "PRINCIPAL"].includes(actor.role)
    ? { level: effectiveLevel(), automatic: auto, manual, inFlight }
    : fail(403, "Not allowed.");
export async function autoTick() {
  const [s, q] = await Promise.all([sample(), measure()]);
  auto = autoLevel({
    eventLoopLagMs: s.eventLoopLagMs,
    heapPct: s.heapPct,
    inFlight,
    backlog: q.level,
  });
  return { auto, effective: effectiveLevel() };
}
export const __setForTest = (m: typeof manual, a: DegradeLevel) => {
  manual = m;
  auto = a;
};
