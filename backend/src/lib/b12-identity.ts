// B12 — refresh tokens (IAM-024) held in an HttpOnly cookie (IAM-035), step-up proof (IAM-022).
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { NextFunction, Request, Response } from "express";
import { prisma } from "./prisma.js";
import { JWT_SECRET } from "../middleware/auth.js";
import { mintToken, sidOf, dropSid } from "./iam-signin-core.js";
import { checkCode } from "./mfa-totp-service.js";
import { idleCheck } from "./session-timeout-service.js";
import { raiseCritical } from "./b12-service.js";
import { fail } from "./b9-common.js";

const db = prisma as any;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const REFRESH_COOKIE = "mau_rt";
const DAYS = 14,
  GRACE_MS = 10_000;
const cookie = (value: string, maxAge: number) =>
  `${REFRESH_COOKIE}=${value}; Path=/api/auth; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;
export const readCookie = (req: Request) =>
  new RegExp(`(?:^|;\\s*)${REFRESH_COOKIE}=([A-Za-z0-9_-]+)`).exec(req.headers.cookie ?? "")?.[1] ??
  "";

async function issue(userId: string, sessionId: string, res: Response, family?: Date) {
  const raw = randomBytes(32).toString("base64url");
  const expiresAt = family ?? new Date(Date.now() + DAYS * 86400000);
  await db.b12RefreshToken.create({ data: { userId, sessionId, tokenHash: sha(raw), expiresAt } });
  res.append("Set-Cookie", cookie(raw, Math.floor((+expiresAt - Date.now()) / 1000)));
}
/** Any sign-in route that answers with a session token also gets a refresh cookie; signing out ends it. */
export function refreshCookies(req: Request, res: Response, next: NextFunction) {
  const json = res.json.bind(res);
  if (req.method !== "POST" || req.path === "/refresh") return next();
  res.json = (body: any) => {
    if (res.statusCode >= 300) return json(body);
    void (async () => {
      if (req.path === "/logout" || req.path === "/logout-all") {
        const sid = sidOf(req.headers.authorization);
        const row = readCookie(req)
          ? await db.b12RefreshToken.findUnique({ where: { tokenHash: sha(readCookie(req)) } })
          : null;
        const who = sid ?? row?.sessionId;
        if (who)
          await db.b12RefreshToken.updateMany({
            where: { sessionId: who },
            data: { revokedAt: new Date() },
          });
        res.append("Set-Cookie", cookie("", 0));
      } else if (typeof body?.token === "string") {
        const t = jwt.decode(body.token) as { sub?: string; sid?: string } | null;
        if (t?.sub && t.sid) await issue(t.sub, t.sid, res);
      }
    })()
      .catch((e) => console.error("refresh cookie", e))
      .finally(() => json(body));
    return res;
  };
  next();
}
export async function refresh(req: Request, res: Response) {
  const end = (message: string) => {
    res.append("Set-Cookie", cookie("", 0));
    return res.status(401).json({ message, code: "SESSION_REVOKED" });
  };
  if (req.headers["x-requested-with"] !== "mau")
    return res.status(403).json({ message: "Refused." });
  const raw = readCookie(req);
  if (!raw) return res.status(401).json({ message: "Sign in." });
  const row = await db.b12RefreshToken.findUnique({ where: { tokenHash: sha(raw) } });
  if (!row || row.revokedAt || row.expiresAt <= new Date()) return end("Sign in again.");
  const session = await prisma.userSession.findUnique({ where: { id: row.sessionId } });
  const user = await prisma.user.findUnique({ where: { id: row.userId } });
  if (
    !session ||
    session.revokedAt ||
    !user?.isActive ||
    (user.sessionsValidFrom && user.sessionsValidFrom > row.createdAt) ||
    (await idleCheck(row.sessionId))
  )
    return end("That session has ended.");
  // single use: the winner of this conditional update rotates; a late replay means the cookie was copied
  const claimed = await db.b12RefreshToken.updateMany({
    where: { id: row.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  if (!claimed.count) {
    const used = (await db.b12RefreshToken.findUnique({ where: { id: row.id } })).usedAt as Date;
    if (Date.now() - +used > GRACE_MS) {
      await db.b12RefreshToken.updateMany({
        where: { sessionId: row.sessionId },
        data: { revokedAt: new Date() },
      });
      await prisma.userSession.update({
        where: { id: row.sessionId },
        data: { revokedAt: new Date(), revokedReason: "refresh_reuse" },
      });
      dropSid(row.sessionId);
      await raiseCritical(
        "refresh-reuse",
        "A sign-in token was used twice",
        `The session of ${user.email} was ended because an old refresh token was presented again.`,
      );
      return end("This session was ended for safety. Sign in again.");
    }
  }
  const token = mintToken(user, row.sessionId, user.mustChangePassword);
  const exp = (jwt.decode(token) as { exp: number }).exp * 1000;
  await prisma.userSession.update({
    where: { id: row.sessionId },
    data: { expiresAt: new Date(Math.max(exp, +session.expiresAt)), lastSeenAt: new Date() },
  });
  await issue(user.id, row.sessionId, res, row.expiresAt);
  res.json({ token, role: user.role });
}
const stepFails = new Map<string, number[]>();
export async function stepUp(actor: { id: string }, sid: string, secret: string) {
  const recent = (stepFails.get(actor.id) ?? []).filter((t) => t > Date.now() - 900_000);
  if (recent.length >= 5) fail(429, "Too many wrong attempts. Wait 15 minutes.");
  const enrolled = !!(await db.userMfa.findUnique({ where: { userId: actor.id } }))?.confirmedAt;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: actor.id } });
  const ok = enrolled
    ? await checkCode(actor.id, secret)
    : await bcrypt.compare(secret, user.passwordHash);
  if (!ok) {
    stepFails.set(actor.id, [...recent, Date.now()]);
    fail(400, enrolled ? "That code is not right." : "That password is not right.");
  }
  stepFails.delete(actor.id);
  return {
    stepUpToken: jwt.sign({ sub: actor.id, sid }, JWT_SECRET, {
      algorithm: "HS256",
      audience: "step-up",
      expiresIn: 300,
    }),
    minutes: 5,
  };
}
