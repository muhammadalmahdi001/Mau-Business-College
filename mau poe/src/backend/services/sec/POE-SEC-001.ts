import { createHmac, createPublicKey, verify as cryptoVerify } from "node:crypto";
import { b64url, ctEqual, fromB64url } from "../../core/crypto";
import { defineService, ensure } from "../../core/service";
import { ALL_ROLES, type Actor, type Role } from "../../core/types";

export interface VerifyIn {
  op: "verify";
  token: string;
  secret?: string;
  publicKeyPem?: string;
  issuer?: string;
  audience?: string;
  /** Claim that carries the host's role names (default 'roles'; a single string is accepted too). */
  roleClaim?: string;
  /** host role name -> PoE role */ roleMap?: Record<string, Role>;
  clockSkewSec?: number;
  subjectClaim?: string;
}
export interface IssueIn {
  op: "issue";
  actorId: string;
  roles: Role[];
  secret: string;
  ttlSec?: number;
  issuer: string;
  audience: string;
}
export interface Out {
  valid?: boolean;
  reason?: string;
  actor?: Actor;
  token?: string;
  expiresAt?: string;
  claims?: Record<string, unknown>;
}

/**
 * Identity adapter (POE-SEC-001). It does not own users: it turns a token minted by the host portal's identity provider into a
 * PoE actor. HS256 (shared secret) and RS256 (public key) are supported; `alg` is taken from our configuration, never trusted
 * from the token header, and `none` is rejected. Roles come from a configurable claim and are mapped to PoE roles; unknown host
 * roles are dropped, and a token with no recognised role is refused rather than treated as a plain user.
 */
export default defineService<VerifyIn | IssueIn, Out>(
  { code: "POE-SEC-001", name: "Reuse the existing LMS identity provider", roles: "any" },
  (i, ctx) => {
    if (i.op === "issue") {
      ensure(i.secret.length >= 32, "signing secret must be at least 32 characters");
      ensure(
        i.roles.length > 0 && i.roles.every((r) => ALL_ROLES.includes(r)),
        "roles must be known PoE roles",
      );
      const iat = Math.floor(ctx.now().getTime() / 1000);
      const exp = iat + Math.min(i.ttlSec ?? 8 * 3600, 24 * 3600);
      const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
      const body = b64url(
        JSON.stringify({
          sub: i.actorId,
          roles: i.roles,
          iss: i.issuer,
          aud: i.audience,
          iat,
          exp,
        }),
      );
      const sig = b64url(createHmac("sha256", i.secret).update(`${head}.${body}`).digest());
      return { token: `${head}.${body}.${sig}`, expiresAt: new Date(exp * 1000).toISOString() };
    }
    const parts = i.token.split(".");
    if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]*$/.test(p)))
      return { valid: false, reason: "malformed token" };
    let header: any, claims: any;
    try {
      header = JSON.parse(Buffer.from(fromB64url(parts[0])).toString());
      claims = JSON.parse(Buffer.from(fromB64url(parts[1])).toString());
    } catch {
      return { valid: false, reason: "malformed token" };
    }
    const signed = `${parts[0]}.${parts[1]}`;
    if (i.publicKeyPem) {
      if (header.alg !== "RS256") return { valid: false, reason: "unexpected algorithm" };
      let ok = false;
      try {
        ok = cryptoVerify(
          "RSA-SHA256",
          Buffer.from(signed),
          createPublicKey(i.publicKeyPem),
          Buffer.from(fromB64url(parts[2])),
        );
      } catch {
        ok = false;
      }
      if (!ok) return { valid: false, reason: "bad signature" };
    } else {
      ensure(
        !!i.secret && i.secret.length >= 32,
        "a verification secret of at least 32 characters (or a public key) must be configured",
      );
      if (header.alg !== "HS256") return { valid: false, reason: "unexpected algorithm" };
      if (!ctEqual(b64url(createHmac("sha256", i.secret!).update(signed).digest()), parts[2]))
        return { valid: false, reason: "bad signature" };
    }
    const now = Math.floor(ctx.now().getTime() / 1000);
    const skew = i.clockSkewSec ?? 30;
    if (typeof claims.exp !== "number") return { valid: false, reason: "token has no expiry" };
    if (claims.exp + skew < now) return { valid: false, reason: "token expired" };
    if (typeof claims.nbf === "number" && claims.nbf - skew > now)
      return { valid: false, reason: "token not valid yet" };
    if (i.issuer && claims.iss !== i.issuer) return { valid: false, reason: "wrong issuer" };
    if (
      i.audience &&
      !(Array.isArray(claims.aud) ? claims.aud.includes(i.audience) : claims.aud === i.audience)
    )
      return { valid: false, reason: "wrong audience" };
    const id = claims[i.subjectClaim ?? "sub"];
    if (typeof id !== "string" || !id) return { valid: false, reason: "token has no subject" };
    const raw = claims[i.roleClaim ?? "roles"];
    const hostRoles: string[] = Array.isArray(raw)
      ? raw.map(String)
      : typeof raw === "string"
        ? [raw]
        : [];
    const roles = [
      ...new Set(
        hostRoles
          .map((r) => i.roleMap?.[r] ?? (ALL_ROLES.includes(r as Role) ? (r as Role) : undefined))
          .filter((r): r is Role => !!r),
      ),
    ];
    if (!roles.length) return { valid: false, reason: "token carries no recognised role" };
    return { valid: true, actor: { id, roles }, claims: { iss: claims.iss, exp: claims.exp } };
  },
);
