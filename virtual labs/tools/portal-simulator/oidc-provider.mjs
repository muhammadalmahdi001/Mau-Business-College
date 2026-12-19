// A small, standards-shaped OpenID Provider used to test the gateway's OIDC adapter (INT-190) with no external service:
// discovery, JWKS (RS256, key rollover), /authorize (code + PKCE S256), /token (client secret optional, PKCE verified, one-use codes).
// It is a TEST provider: users are a fixed in-memory table and /authorize signs in whoever `login_hint` names.
// `defects` switches on deliberate faults so the negative tests can prove the adapter refuses them.
import http from "node:http";
import { generateKeyPairSync, createSign, createHash, randomBytes } from "node:crypto";
const b64u = (b) => Buffer.from(b).toString("base64url");
export class OidcProvider {
  constructor({ clientId = "mau-gateway", clientSecret = "", users = {}, redirectUris = [] } = {}) {
    Object.assign(this, {
      clientId,
      clientSecret,
      users,
      redirectUris,
      codes: new Map(),
      defects: {},
      issuer: "",
      calls: { jwks: 0, token: 0, authorize: 0 },
    });
    this.keys = [];
    this.rotate();
  }
  rotate() {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 }),
      kid = `k-${randomBytes(3).toString("hex")}`;
    this.keys.unshift({
      kid,
      privateKey,
      jwk: { ...publicKey.export({ format: "jwk" }), kid, use: "sig", alg: "RS256" },
    });
    return kid;
  }
  sign(claims, { kid = this.keys[0].kid, alg = "RS256", key = this.keys[0].privateKey } = {}) {
    const h = b64u(JSON.stringify({ alg, typ: "JWT", kid })),
      p = b64u(JSON.stringify(claims));
    if (alg === "none") return `${h}.${p}.`;
    const s = createSign("sha256").update(`${h}.${p}`).sign(key);
    return `${h}.${p}.${b64u(s)}`;
  }
  idToken(user, nonce) {
    const t = Math.floor(Date.now() / 1000),
      d = this.defects;
    return this.sign(
      {
        iss: d.wrongIssuer ? "https://evil.example" : this.issuer,
        sub: user.sub,
        aud: d.wrongAudience ? "someone-else" : this.clientId,
        exp: d.expired ? t - 3600 : t + 300,
        iat: t,
        nonce: d.wrongNonce ? "not-the-nonce" : nonce,
        ...user.claims,
      },
      {
        alg: d.alg || "RS256",
        ...(d.signWithOtherKey
          ? { key: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey }
          : {}),
      },
    );
  }
  async listen(port = 0) {
    this.server = http.createServer((req, res) =>
      this.handle(req, res).catch((e) => {
        res.writeHead(500);
        res.end(String(e.message));
      }),
    );
    await new Promise((ok) => this.server.listen(port, "127.0.0.1", ok));
    this.issuer = `http://127.0.0.1:${this.server.address().port}`;
    return this.issuer;
  }
  close() {
    return new Promise((ok) => {
      this.server?.closeAllConnections?.();
      this.server?.close(ok);
    });
  }
  async handle(req, res) {
    const u = new URL(req.url, this.issuer),
      json = (s, o) => {
        res.writeHead(s, { "Content-Type": "application/json" });
        res.end(JSON.stringify(o));
      };
    if (u.pathname === "/.well-known/openid-configuration")
      return json(200, {
        issuer: this.issuer,
        authorization_endpoint: `${this.issuer}/authorize`,
        token_endpoint: `${this.issuer}/token`,
        jwks_uri: `${this.issuer}/jwks.json`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        code_challenge_methods_supported: ["S256"],
      });
    if (u.pathname === "/jwks.json") {
      this.calls.jwks++;
      return json(200, { keys: this.keys.map((k) => k.jwk) });
    }
    if (u.pathname === "/authorize") {
      this.calls.authorize++;
      const q = u.searchParams,
        ru = q.get("redirect_uri"),
        back = (o) => {
          const r = new URL(ru);
          for (const [k, v] of Object.entries(o)) r.searchParams.set(k, v);
          if (q.get("state")) r.searchParams.set("state", q.get("state"));
          res.writeHead(302, { Location: r.toString() });
          res.end();
        };
      if (
        q.get("client_id") !== this.clientId ||
        !this.redirectUris.includes(ru) ||
        q.get("response_type") !== "code" ||
        q.get("code_challenge_method") !== "S256" ||
        !q.get("code_challenge")
      )
        return json(400, { error: "invalid_request" });
      const user = this.users[q.get("login_hint") || this.autoUser || ""]; // autoUser lets a real browser click through without a login screen if (!user) return back({ error: 'access_denied' });
      const code = randomBytes(16).toString("hex");
      this.codes.set(code, {
        user,
        nonce: q.get("nonce"),
        challenge: q.get("code_challenge"),
        redirect: ru,
        exp: Date.now() + 60000,
      });
      return back({ code });
    }
    if (u.pathname === "/token" && req.method === "POST") {
      this.calls.token++;
      let body = "";
      for await (const c of req) body += c;
      const f = new URLSearchParams(body),
        c = this.codes.get(f.get("code"));
      this.codes.delete(f.get("code"));
      if (this.clientSecret && f.get("client_secret") !== this.clientSecret)
        return json(401, { error: "invalid_client" });
      if (
        !c ||
        c.exp < Date.now() ||
        f.get("grant_type") !== "authorization_code" ||
        f.get("redirect_uri") !== c.redirect ||
        f.get("client_id") !== this.clientId
      )
        return json(400, { error: "invalid_grant" });
      if (
        b64u(
          createHash("sha256")
            .update(f.get("code_verifier") || "")
            .digest(),
        ) !== c.challenge
      )
        return json(400, { error: "invalid_grant", error_description: "PKCE verification failed" });
      return json(200, {
        token_type: "Bearer",
        access_token: randomBytes(8).toString("hex"),
        expires_in: 300,
        id_token: this.idToken(c.user, c.nonce),
      });
    }
    json(404, { error: "not_found" });
  }
}
