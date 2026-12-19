import type { NextFunction, Request, Response } from "express";
import { verifyAccessToken } from "../lib/jwt-claims.js";
import { JWT_SECRET } from "./auth.js";
import { prisma } from "../lib/prisma.js";
import { TtlCache } from "../lib/ttl-cache.js";
import { sessionAlive } from "../lib/session-revocation-service.js"; // A36 IAM022
import { setSidInvalidator } from "../lib/iam-signin-core.js";
import { idleCheck } from "../lib/session-timeout-service.js"; // A37 SEC055
import {
  evaluateAccountState,
  revalidationConfig,
  type AccountSnapshot,
} from "../lib/account-state.js";

// A1 (SG-003, IAM-012, IAM-031): deactivation or a role change takes effect within the cache TTL
// instead of waiting for the JWT to expire. Mounted globally on /api next to enforceRoleScope, so
// requireAuth keeps its original synchronous contract. Requests without a valid bearer token pass
// through untouched (public routes and the normal 401 path stay the responsibility of requireAuth).
//   AUTH_REVALIDATE_ACCOUNT=false          turns it off
//   AUTH_REVALIDATE_TTL_SECONDS=30         cache window (0 = check every request)
const cfg = revalidationConfig();
const cache = new TtlCache<AccountSnapshot>(cfg.ttlMs, 2000);

/** Call after deactivating a user or changing a role to drop the cached verdict immediately. */
// A36 IAM022 — a token that names a session (sid) is refused once that session is ended.
const sidCache = new TtlCache<boolean>(cfg.ttlMs, 5000);
setSidInvalidator((sid) => sidCache.invalidate(sid));
export function invalidateAccountState(userId?: string) {
  cache.invalidate(userId);
}

export async function revalidateSession(req: Request, res: Response, next: NextFunction) {
  if (!cfg.enabled) return next();
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) return next();
  let payload: { sub?: string; role?: string; iat?: number; sid?: string };
  try {
    payload = verifyAccessToken(authorization.slice(7), JWT_SECRET) as unknown as {
      sub?: string;
      role?: string;
      iat?: number;
      sid?: string;
    };
  } catch {
    return next(); // invalid/expired: requireAuth answers 401
  }
  if (!payload.sub || !payload.role) return next();
  const userId = payload.sub;
  try {
    const account = await cache.getOrLoad(userId, () =>
      prisma.user.findUnique({
        where: { id: userId },
        select: { isActive: true, role: true, sessionsValidFrom: true },
      }),
    );
    if (evaluateAccountState(payload.role, account, payload.iat) !== "OK") {
      return res
        .status(401)
        .json({ message: "Session is no longer valid. Sign in again.", code: "SESSION_REVOKED" });
    }
    if (payload.sid && !(await sidCache.getOrLoad(payload.sid, () => sessionAlive(payload.sid!)))) {
      return res
        .status(401)
        .json({ message: "This session was ended. Sign in again.", code: "SESSION_REVOKED" });
    }
    if (payload.sid && (await idleCheck(payload.sid))) {
      sidCache.invalidate(payload.sid);
      return res
        .status(401)
        .json({
          message: "You were signed out after a period of inactivity. Sign in again.",
          code: "SESSION_IDLE",
        });
    } // A37 SEC055
  } catch {
    if (cfg.failClosed)
      return res.status(503).json({ message: "Unable to verify the session. Try again shortly." });
  }
  return next();
}
