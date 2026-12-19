import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { signJwt, exchangeJwt, PORTAL_JWT_SECRET, DEFAULT_ROLE_MAP } from "../../core/portal.mjs";
export default svc({
  id: "PTL-101",
  lab: "PTLLAB",
  title: "Portal SSO token inspector & exchange tester (HS256 JWT, default-deny roles)",
  summary:
    "Runs the production JWT exchange logic on a supplied portal token, or (blank) on a freshly minted valid token plus four attack/failure variants (alg=none, bad signature, expired, unmapped role), showing the exact accept/reject decision and reason for each.",
  actor: "admin",
  fields: [
    f("jwt", "area", "", "blank = self-test with minted tokens"),
    f("issuer", "text", "college-portal"),
    f("audience", "text", "vtl"),
    f("roleMap", "json", DEFAULT_ROLE_MAP),
  ],
  run(i) {
    const secret = PORTAL_JWT_SECRET(),
      opt = { secret, issuer: i.issuer, audience: i.audience, roleMap: i.roleMap },
      tryX = (t) => {
        try {
          const u = exchangeJwt(t, opt);
          return { accepted: true, user: u };
        } catch (e) {
          return { accepted: false, status: e.status, reason: e.message };
        }
      };
    if (i.jwt.trim()) {
      const parts = i.jwt.trim().split(".");
      need(parts.length === 3, "a JWT has 3 dot-separated parts");
      let claims = null;
      try {
        claims = JSON.parse(Buffer.from(parts[1], "base64url"));
      } catch {
        /* reported by exchange */
      }
      return {
        decision: tryX(i.jwt.trim()),
        claimsShown: claims
          ? {
              sub: claims.sub,
              role: claims.role,
              iss: claims.iss,
              aud: claims.aud,
              exp: claims.exp ? new Date(claims.exp * 1000).toISOString() : null,
            }
          : null,
      };
    }
    const now = Math.floor(Date.now() / 1000),
      base = {
        sub: "lec-0042",
        name: "J. Mwangi",
        role: "lecturer",
        iss: i.issuer,
        aud: i.audience,
        exp: now + 600,
      },
      good = signJwt(base, secret),
      none = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${Buffer.from(JSON.stringify(base)).toString("base64url")}.`,
      parts = good.split("."),
      forged = `${parts[0]}.${Buffer.from(JSON.stringify({ ...base, role: "admin" })).toString("base64url")}.${parts[2]}`,
      tests = [
        ["valid token", good, true],
        ["alg=none attack", none, false],
        ["payload tampered (role escalated), old signature", forged, false],
        ["expired token", signJwt({ ...base, exp: now - 3600 }, secret), false],
        ['unmapped portal role "cleaner"', signJwt({ ...base, role: "cleaner" }, secret), false],
        ["wrong audience", signJwt({ ...base, aud: "other-app" }, secret), false],
      ].map(([name, tok, expect]) => {
        const r = tryX(tok);
        return { test: name, ...r, expectedAccepted: expect, passed: r.accepted === expect };
      });
    return {
      selfTest: tests,
      allPassed: tests.every((t) => t.passed),
      configuredIssuer: i.issuer,
      configuredAudience: i.audience,
      secretSource: process.env.VTL_PORTAL_JWT_SECRET
        ? "VTL_PORTAL_JWT_SECRET"
        : process.env.VTL_SECRET
          ? "VTL_SECRET"
          : "DEV DEFAULT: change before connecting the portal",
    };
  },
});
