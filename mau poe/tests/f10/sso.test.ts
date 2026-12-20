import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boot } from "../f8/helpers";
import { createHttpServer } from "../../src/backend/runtime/server";
import { hashPassword } from "../../src/backend/core/crypto";
import { C } from "../../src/backend/runtime/collections";

/** A tiny stand-in for the portal: /auth, OIDC discovery, jwks, authorize (auto-approves) and token. */
async function fakePortal() {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
  const state = { up: true, codes: new Map<string, any>(), authCalls: 0 };
  const b64u = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const s: Server = createServer((req, res) => {
    const u = new URL(req.url!, "http://x");
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString();
      const j = (st: number, o: unknown) => (res.writeHead(st, { "Content-Type": "application/json" }), res.end(JSON.stringify(o)));
      if (!state.up) return j(503, { message: "down" });
      const origin = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
      if (u.pathname === "/api/sync/poe/auth") {
        state.authCalls++;
        if (req.headers["x-portal-key"] !== "k".repeat(30)) return j(401, { error: "bad_key" });
        const b = JSON.parse(body);
        if (b.externalId === "S100" && b.password === "portal-password-1") return j(200, { externalId: "S100", name: "Amina Student", role: "student" });
        return j(401, { error: "invalid" });
      }
      if (u.pathname === "/api/sync/poe/oidc/.well-known/openid-configuration")
        return j(200, { issuer: `${origin}/iss`, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, jwks_uri: `${origin}/jwks` });
      if (u.pathname === "/jwks") return j(200, { keys: [jwk] });
      if (u.pathname === "/authorize") {
        const code = randomBytes(8).toString("hex");
        state.codes.set(code, { cc: u.searchParams.get("code_challenge"), nonce: u.searchParams.get("nonce") });
        const back = new URL(u.searchParams.get("redirect_uri")!);
        back.searchParams.set("code", code);
        back.searchParams.set("state", u.searchParams.get("state")!);
        res.writeHead(302, { Location: back.toString() });
        return void res.end();
      }
      if (u.pathname === "/token") {
        const f = new URLSearchParams(body);
        const c = state.codes.get(f.get("code")!);
        if (!c || f.get("client_secret") !== "c".repeat(30) || createHash("sha256").update(f.get("code_verifier")!).digest("base64url") !== c.cc) return j(400, { error: "invalid_grant" });
        state.codes.delete(f.get("code")!);
        const head = b64u({ alg: "RS256", kid: "k1", typ: "JWT" });
        const pay = b64u({ iss: `${origin}/iss`, aud: "mau-poe", sub: "S100", name: "Amina Student", role: "student", nonce: c.nonce, exp: Math.floor(Date.now() / 1000) + 300 });
        const sig = createSign("RSA-SHA256").update(`${head}.${pay}`).sign(privateKey).toString("base64url");
        return j(200, { id_token: `${head}.${pay}.${sig}`, access_token: "x", token_type: "Bearer" });
      }
      j(404, {});
    });
  });
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  return { s, state, url: `http://127.0.0.1:${(s.address() as AddressInfo).port}` };
}

async function setup() {
  const portal = await fakePortal();
  const app = await boot();
  const dir = mkdtempSync(join(tmpdir(), "poe-sso-"));
  const server = createHttpServer(app as any, { staticDir: dir, log: () => {} });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  Object.assign(process.env, {
    POE_PORTAL_API_URL: portal.url, POE_PORTAL_KEY: "k".repeat(30), POE_OIDC_CLIENT_SECRET: "c".repeat(30),
    POE_PUBLIC_URL: base, POE_FRONTEND_URL: "https://poe-frontend.example", POE_PORTAL_FALLBACK_DAYS: "14",
  });
  return { portal, app, server, base };
}
const login = (base: string, username: string, password: string) =>
  fetch(`${base}/api/poe/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username, password }) });

test("SSO: start -> portal -> callback issues a POE token and sends it to the frontend", async () => {
  const { portal, app, server, base } = await setup();
  try {
    assert.deepEqual(await (await fetch(`${base}/api/poe/auth/sso/config`)).json(), { enabled: true, startUrl: `${base}/api/poe/auth/sso/start` });
    const start = await fetch(`${base}/api/poe/auth/sso/start`, { redirect: "manual" });
    assert.equal(start.status, 302);
    const cookie = start.headers.get("set-cookie")!.split(";")[0];
    const authz = await fetch(start.headers.get("location")!, { redirect: "manual" });
    const cbUrl = authz.headers.get("location")!;
    // a callback without the browser's state cookie is refused
    const noCookie = await fetch(cbUrl, { redirect: "manual" });
    assert.match(noCookie.headers.get("location")!, /sso_error/);
    const cb = await fetch(cbUrl, { redirect: "manual", headers: { cookie } });
    assert.equal(cb.status, 302);
    const loc = cb.headers.get("location")!;
    assert.match(loc, /^https:\/\/poe-frontend\.example\/#sso=/);
    const t = JSON.parse(Buffer.from(loc.split("#sso=")[1], "base64url").toString());
    const me = await (await fetch(`${base}/api/poe/me`, { headers: { Authorization: `Bearer ${t.token}` } })).json();
    assert.equal(me.actor.id, "S100");
    assert.deepEqual(me.actor.roles, ["student"]);
  } finally {
    server.closeAllConnections(); server.close(); portal.s.closeAllConnections();
    portal.s.close();
  }
});

test("password sign-in: portal first, cached verifier when the portal is down, never after a refusal", async () => {
  const { portal, app, server, base } = await setup();
  try {
    assert.equal((await login(base, "S100", "portal-password-1")).status, 200);
    assert.equal((await login(base, "S100", "wrong-password-xx")).status, 401);
    // portal goes down: the cached verifier still lets the person in, a wrong password still fails
    portal.state.up = false;
    assert.equal((await login(base, "S100", "portal-password-1")).status, 200);
    assert.equal((await login(base, "S100", "wrong-password-xx")).status, 401);
    // the cache expires
    const u: any = app.store.get(C.users, "s100");
    u.portalVerifiedAt = new Date(Date.now() - 20 * 86_400_000).toISOString();
    app.store.put(C.users, "s100", u);
    assert.equal((await login(base, "S100", "portal-password-1")).status, 401);
    // a local account works with the portal down and without it ever being asked about a portal user
    app.store.put(C.users, "local.admin", { username: "local.admin", roles: ["institution_admin"], passwordHash: hashPassword("local-password-123"), mfa: null, createdAt: new Date().toISOString() });
    assert.equal((await login(base, "local.admin", "local-password-123")).status, 200);
    // portal back up and it says no -> portal-owned accounts are refused even though the cache would match
    portal.state.up = true;
    assert.equal((await login(base, "S100", "portal-password-1")).status, 200); // refreshes the cache
    const stale: any = app.store.get(C.users, "s100");
    stale.passwordHash = hashPassword("old-cached-password");
    app.store.put(C.users, "s100", stale);
    assert.equal((await login(base, "S100", "old-cached-password")).status, 401);
  } finally {
    server.closeAllConnections(); server.close(); portal.s.closeAllConnections();
    portal.s.close();
  }
});
