import { test } from "node:test";
import assert from "node:assert/strict";
import { validate, check } from "../../shared/utilities/schema.mjs";
import { signJwt, verifyJwt } from "../../shared/utilities/jwt.mjs";
import { signBody, verifyBody } from "../../shared/utilities/sig.mjs";
import { RateLimiter } from "../../shared/utilities/ratelimit.mjs";
import { ALL, envelope, data, EVENT_TYPES } from "../../shared/schemas/definitions.mjs";
import {
  vtlRoleFor,
  neutralRole,
  VBL_ROLES,
  VBL_TO_VTL,
} from "../../integration/authentication/roles.mjs";
import { Store } from "../../integration/identity-mapping/store.mjs";
import { Audit } from "../../integration/audit/audit.mjs";
import { loadConfig, assertProduction } from "../../integration/configuration/config.mjs";

test("schema validator: types, required, enum, pattern, additionalProperties, nested arrays", () => {
  const s = {
    type: "object",
    required: ["a"],
    additionalProperties: false,
    properties: {
      a: { type: "integer", minimum: 1 },
      b: { enum: ["x", "y"] },
      c: { type: "array", items: { type: "string", pattern: "^z" } },
    },
  };
  assert.equal(check(s, { a: 1, b: "x", c: ["zz"] }).ok, true);
  assert.equal(validate(s, { a: 0 }).length, 1);
  assert.equal(validate(s, {}).length, 1);
  assert.equal(validate(s, { a: 1, q: 1 }).length, 1);
  assert.equal(validate(s, { a: 1, b: "n" }).length, 1);
  assert.equal(validate(s, { a: 1, c: ["no"] }).length, 1);
  assert.equal(validate({ type: "string", format: "date-time" }, "not a date").length, 1);
  assert.equal(validate({ type: "string", format: "date-time" }, "2026-11-03T10:00:00Z").length, 0);
});
test("every event type has a data contract, and all contracts are valid objects with ids", () => {
  for (const t of EVENT_TYPES) assert.ok(data[t], `data schema for ${t}`);
  assert.equal(envelope.properties.type.enum.length, EVENT_TYPES.length);
  for (const [k, v] of Object.entries(ALL)) assert.ok(v.type, k);
});
test("JWT: round trip; wrong secret, expiry, nbf, issuer, audience and alg confusion are refused", () => {
  const now = Math.floor(Date.now() / 1000),
    c = { iss: "i", aud: "a", sub: "s", exp: now + 60 },
    k = "k".repeat(40);
  assert.equal(verifyJwt(signJwt(c, k), k, { issuer: "i", audience: "a" }).sub, "s");
  assert.throws(() => verifyJwt(signJwt(c, k), "other"), /signature/);
  assert.throws(() => verifyJwt(signJwt({ ...c, exp: now - 100 }, k), k), /expired/);
  assert.throws(() => verifyJwt(signJwt({ ...c, nbf: now + 500 }, k), k), /not yet/);
  assert.throws(() => verifyJwt(signJwt(c, k), k, { issuer: "x" }), /issuer/);
  assert.throws(() => verifyJwt(signJwt(c, k), k, { audience: "x" }), /audience/);
  assert.throws(
    () => verifyJwt(signJwt({ ...c, exp: undefined }, k), k),
    /expired/,
    "exp is mandatory",
  );
  const hs512 = `${Buffer.from('{"alg":"HS512"}').toString("base64url")}.${Buffer.from(JSON.stringify(c)).toString("base64url")}.x`;
  assert.throws(() => verifyJwt(hs512, k), /refused/);
});
test("HMAC signing: timestamp window, tamper and missing secret", () => {
  const sec = "s".repeat(32),
    body = '{"a":1}',
    { timestamp, signature } = signBody(sec, body);
  assert.equal(verifyBody(sec, { timestamp, signature }, body).ok, true);
  assert.equal(verifyBody(sec, { timestamp, signature }, body + " ").ok, false);
  assert.equal(verifyBody("", { timestamp, signature }, body).ok, false);
  assert.equal(
    verifyBody(sec, { timestamp, signature }, body, { now: Date.now() + 10 * 60000 }).ok,
    false,
  );
  assert.equal(verifyBody(sec, { timestamp: "abc", signature }, body).ok, false);
});
test("rate limiter: window, per-key isolation, reset", () => {
  let t = 0;
  const r = new RateLimiter({ limit: 2, windowMs: 1000, now: () => t });
  assert.ok(r.take("a").ok && r.take("a").ok);
  assert.equal(r.take("a").ok, false);
  assert.ok(r.take("b").ok);
  t = 1001;
  assert.ok(r.take("a").ok);
});
test("role contract: default deny, no broad equivalence", () => {
  for (const r of VBL_ROLES) assert.ok(Object.hasOwn(VBL_TO_VTL, r), `${r} is explicitly decided`);
  assert.equal(vtlRoleFor("institution_admin"), "trainer");
  assert.equal(vtlRoleFor("platform_admin"), "admin");
  assert.equal(vtlRoleFor("qa"), null);
  assert.equal(vtlRoleFor("made_up"), null);
  assert.equal(vtlRoleFor("student", "bogus"), null);
  assert.equal(vtlRoleFor("qa", "trainer"), "trainer");
  assert.equal(neutralRole("platform_admin"), "root_administrator");
  assert.equal(neutralRole("qa"), null);
  assert.ok(
    !Object.values(VBL_TO_VTL).includes("admin") ||
      Object.entries(VBL_TO_VTL).filter(([, v]) => v === "admin").length === 1,
    "only one VBL role reaches VTL admin",
  );
});
test("store + audit: immutability triggers, re-entrant transactions, savepoint rollback, chain verify", () => {
  const s = new Store(),
    a = new Audit(s);
  const t = new Date().toISOString();
  s.tx(() => {
    s.run(
      "INSERT INTO identities(unified_id,institution_code,role,vbl_user_id,created_at,updated_at) VALUES ('mp_1','I','student','u1',?,?)",
      t,
      t,
    );
    a.record("x", "outer");
  });
  assert.throws(
    () =>
      s.tx(() => {
        s.run(
          "INSERT INTO identities(unified_id,institution_code,role,vbl_user_id,created_at,updated_at) VALUES ('mp_2','I','student','u2',?,?)",
          t,
          t,
        );
        throw new Error("boom");
      }),
    /boom/,
  );
  assert.equal(s.get("SELECT COUNT(*) n FROM identities").n, 1, "rolled back");
  assert.throws(
    () =>
      s.tx(() => {
        s.tx(() => {
          s.run(
            "INSERT INTO identities(unified_id,institution_code,role,vbl_user_id,created_at,updated_at) VALUES ('mp_3','I','student','u3',?,?)",
            t,
            t,
          );
          throw new Error("inner");
        });
      }),
    /inner/,
  );
  assert.equal(s.get("SELECT COUNT(*) n FROM identities").n, 1);
  assert.throws(
    () => s.run("UPDATE identities SET vbl_user_id='z' WHERE unified_id='mp_1'"),
    /immutable/,
  );
  assert.throws(() => s.run("DELETE FROM audit_log"), /append-only/);
  for (let i = 0; i < 5; i++) a.record("t", "a" + i, null, { i });
  assert.deepEqual(a.verify(), { ok: true, checked: 6 });
});
test("config: production refuses to start without strong secrets and an https public URL; dev gets random per-process secrets", () => {
  assert.ok(assertProduction(loadConfig({ NODE_ENV: "production" })).length >= 6);
  const good = Object.fromEntries(
    [
      "MAU_VTL_PORTAL_JWT_SECRET",
      "MAU_VTL_PORTAL_SECRET",
      "MAU_EVENT_SECRET_VBL",
      "MAU_EVENT_SECRET_VTL",
      "MAU_EVENT_SECRET_PORTAL",
      "MAU_VBL_WEBHOOK_SECRET",
    ].map((k) => [k, "p".repeat(40)]),
  );
  assert.deepEqual(
    assertProduction(
      loadConfig({ NODE_ENV: "production", ...good, MAU_PUBLIC_URL: "https://vbl.mau.ac.ke" }),
    ),
    [],
  );
  assert.equal(
    assertProduction(loadConfig({ NODE_ENV: "production", ...good, MAU_PUBLIC_URL: "http://x" }))
      .length,
    1,
  );
  const d1 = loadConfig({}),
    d2 = loadConfig({});
  assert.notEqual(d1.secrets.vtlPortalJwt, d2.secrets.vtlPortalJwt);
  assert.match(d1.secrets.vtlPortalJwt, /not-for-production/);
});
