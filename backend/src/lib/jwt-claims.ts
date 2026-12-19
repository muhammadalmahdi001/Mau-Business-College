// B8 IAM-036: one place that says who issues our access tokens, who they are for, and how they are checked.
// Every token we mint carries `iss`, `aud` and `exp`; every place that reads one must check all three.
import jwt from "jsonwebtoken";

export const JWT_ISSUER = process.env.JWT_ISSUER?.trim() || "kvbdtc-lms";
export const JWT_AUDIENCE = process.env.JWT_AUDIENCE?.trim() || "kvbdtc-lms-api";

/** Options for jwt.sign — the expiry is added by the caller. */
export const JWT_SIGN_CLAIMS = { issuer: JWT_ISSUER, audience: JWT_AUDIENCE } as const;

/**
 * Verify one of our access tokens. Rejects a wrong algorithm, a wrong issuer, a wrong audience, an expired token
 * and a token that has no expiry at all (a token that never expires is never accepted).
 */
export function verifyAccessToken(token: string, secret: string): jwt.JwtPayload {
  const p = jwt.verify(token, secret, {
    algorithms: ["HS256"],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    clockTolerance: 5,
  });
  if (typeof p === "string" || typeof p.exp !== "number")
    throw new jwt.JsonWebTokenError("token has no expiry");
  return p;
}
