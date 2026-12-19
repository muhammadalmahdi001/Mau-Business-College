import { createHmac } from "node:crypto";
import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { signJwt } from "../../core/portal.mjs";
const WEAK = [
  "secret",
  "secret123",
  "password",
  "123456",
  "changeme",
  "jwtsecret",
  "admin",
  "key",
  "test",
  "your-256-bit-secret",
];
export default svc({
  id: "CYB-106",
  lab: "CYBLAB",
  title: "JWT inspector: signature check, weak secrets and dangerous claims",
  summary:
    "Decodes a JSON Web Token, verifies an HS256 signature against a candidate secret, tests the secret against a weak-secret list, and flags alg=none, missing/long expiry, missing audience/issuer and sensitive data in the payload.",
  fields: [
    f("token", "area", "", "blank = build a sample token"),
    f("secretGuess", "text", "secret123"),
    f("maxLifetimeMinutes", "number", 60),
  ],
  run(i) {
    const now = Math.floor(Date.now() / 1000);
    let tok = i.token.trim();
    if (!tok)
      tok = signJwt(
        {
          sub: "student1",
          name: "Student One",
          role: "student",
          email: "student1@college.example",
          iat: now,
          exp: now + 86400 * 7,
        },
        "secret123",
      );
    const parts = tok.split(".");
    need(parts.length === 3, "a JWT has three dot-separated parts");
    let H, Pl;
    try {
      H = JSON.parse(Buffer.from(parts[0], "base64url"));
      Pl = JSON.parse(Buffer.from(parts[1], "base64url"));
    } catch {
      throw Object.assign(new Error("header/payload are not base64url JSON"), { status: 422 });
    }
    const issues = [],
      sev = (s, m) => issues.push({ severity: s, issue: m });
    const sigOk =
      H.alg === "HS256"
        ? createHmac("sha256", i.secretGuess)
            .update(`${parts[0]}.${parts[1]}`)
            .digest("base64url") === parts[2]
        : null;
    if (/^none$/i.test(H.alg)) sev("CRITICAL", "alg=none: the server must reject unsigned tokens");
    else if (H.alg !== "HS256") sev("INFO", `alg ${H.alg}: signature cannot be checked here`);
    if (sigOk) {
      sev(
        WEAK.includes(i.secretGuess) ? "CRITICAL" : "INFO",
        WEAK.includes(i.secretGuess)
          ? `Signature verifies with the guessed secret "${i.secretGuess}", which is in the weak-secret list: anyone can forge tokens`
          : "Signature verifies with the supplied secret",
      );
    } else if (sigOk === false) sev("INFO", "Signature does not verify with the supplied secret");
    if (Pl.exp === undefined) sev("HIGH", "no exp claim: token never expires");
    else {
      if (Pl.exp < now) sev("MEDIUM", "token is expired");
      const life = (Pl.exp - (Pl.iat ?? now)) / 60;
      if (life > i.maxLifetimeMinutes)
        sev(
          "MEDIUM",
          `lifetime ${Math.round(life)} min exceeds policy ${i.maxLifetimeMinutes} min`,
        );
    }
    if (!Pl.aud) sev("LOW", "no aud: token could be replayed to another service");
    if (!Pl.iss) sev("LOW", "no iss claim");
    for (const k of Object.keys(Pl))
      if (/pass|secret|pin|card|ssn/i.test(k))
        sev("HIGH", `sensitive claim "${k}" in an unencrypted payload`);
    if (Pl.email)
      sev("LOW", "PII (email) in payload: JWT payloads are readable by anyone holding the token");
    if (H.kid && /[\/\\'";]|\.\./.test(H.kid))
      sev("HIGH", "kid contains path/SQL characters: possible injection");
    return {
      header: H,
      payload: Pl,
      signatureCheckedWith: i.secretGuess,
      signatureValid: sigOk,
      issues,
      risk: issues.some((x) => x.severity === "CRITICAL")
        ? "CRITICAL"
        : issues.some((x) => x.severity === "HIGH")
          ? "HIGH"
          : issues.some((x) => x.severity === "MEDIUM")
            ? "MEDIUM"
            : "LOW",
      serverRules: [
        "Pin the expected algorithm; never trust the alg header",
        "Use a 256-bit random secret or asymmetric keys",
        "Short lifetimes + refresh tokens; validate exp, iss, aud",
      ],
    };
  },
});
