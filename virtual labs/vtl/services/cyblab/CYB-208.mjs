import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { createHash } from "node:crypto";
const s256 = (v) => createHash("sha256").update(v, "ascii").digest("base64url");
export default svc({
  id: "CYB-208",
  lab: "CYBLAB",
  title:
    "OAuth 2.0 authorization-code + PKCE checker (RFC 7636): verifier, challenge & request audit",
  summary:
    "Validates a PKCE code_verifier (length and character set), computes the S256 code_challenge, verifies a presented challenge/verifier pair and audits the authorization request for the classic errors: implicit flow, plain method, missing or low-entropy state, http or wildcard redirect URIs and prefix-matched redirects.",
  fields: [
    f("codeVerifier", "text", "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    f("presentedChallenge", "text", "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"),
    f("request", "json", {
      response_type: "code",
      client_id: "vtl-web",
      redirect_uri: "https://portal.college.example/vtl/callback",
      scope: "openid profile",
      state: "k3Jf9aQx7LmZp2Rv8TcW",
      code_challenge_method: "S256",
    }),
    f("registeredRedirects", "json", ["https://portal.college.example/vtl/callback"]),
  ],
  run(i) {
    const v = i.codeVerifier,
      probs = [],
      R = i.request;
    if (v.length < 43 || v.length > 128)
      probs.push(`verifier length ${v.length}: must be 43-128 characters`);
    if (!/^[A-Za-z0-9\-._~]*$/.test(v))
      probs.push("verifier contains characters outside the unreserved set [A-Za-z0-9-._~]");
    const chal = s256(v),
      pair = chal === i.presentedChallenge,
      issues = [];
    if (R.response_type === "token")
      issues.push(
        "implicit flow (response_type=token): deprecated, tokens leak via URL and history; use code + PKCE",
      );
    else if (R.response_type !== "code")
      issues.push(`unsupported response_type "${R.response_type}"`);
    if (!R.client_id) issues.push("client_id missing");
    if (R.code_challenge_method === "plain")
      issues.push(
        'PKCE method "plain": an interceptor sees the challenge = verifier; require S256',
      );
    else if (R.code_challenge_method !== "S256")
      issues.push("PKCE not requested: public clients must send code_challenge with S256");
    if (!R.state || R.state.length < 16)
      issues.push("state missing or shorter than 16 characters: CSRF on the redirect is possible");
    else if (new Set(R.state).size < 8)
      issues.push("state has low character variety: use a CSPRNG value");
    const ru = String(R.redirect_uri || "");
    if (!ru) issues.push("redirect_uri missing");
    else {
      if (/^http:\/\/(?!localhost|127\.0\.0\.1)/.test(ru))
        issues.push("redirect_uri uses plain http: the authorization code can be sniffed");
      if (/\*/.test(ru)) issues.push("wildcard in redirect_uri");
      if (!i.registeredRedirects.includes(ru))
        issues.push(
          i.registeredRedirects.some((r) => ru.startsWith(r))
            ? "redirect_uri only PREFIX-matches a registered URI: open-redirect risk, require exact match"
            : "redirect_uri is not registered for this client: reject the request (never redirect)",
        );
    }
    if (/openid/.test(R.scope || "") && !R.nonce)
      issues.push("OpenID Connect request without nonce: ID-token replay possible");
    need(i.codeVerifier.length > 0, "codeVerifier required");
    return {
      verifierProblems: probs,
      verifierValid: !probs.length,
      computedS256Challenge: chal,
      presentedChallengeMatches: pair,
      tokenEndpointDecision:
        pair && !probs.length
          ? "ISSUE TOKEN"
          : "REJECT: invalid_grant (verifier does not hash to the stored challenge)",
      requestIssues: issues,
      requestVerdict: issues.length ? "FIX BEFORE DEPLOYMENT" : "OK",
      rfc7636TestVector:
        "verifier dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk -> challenge E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      why: "PKCE binds the authorization code to the client that started the flow, so a stolen code is useless without the secret verifier.",
    };
  },
});
