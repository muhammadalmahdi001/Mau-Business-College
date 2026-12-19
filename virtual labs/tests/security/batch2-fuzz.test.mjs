// INT-186 (PRD-SEC-08): fuzz and property tests. Seeded (reproducible: MAU_FUZZ_SEED), thousands of cases per target. The properties:
// Also covers: INT-154 (deep-link resolver fuzzed), INT-190 (ID-token validator fuzzed), INT-192 (role table fuzzed).
// parsers never throw anything but a controlled error, never accept a mutated credential, valid inputs always pass, and the router never
// answers with a server error or stops answering whatever it is sent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../helpers/stack.mjs";
import { startLite } from "../helpers/lite.mjs";
import { validate } from "../../shared/utilities/schema.mjs";
import { ALL } from "../../shared/schemas/definitions.mjs";
import { signJwt, verifyJwt } from "../../shared/utilities/jwt.mjs";
import { signBody, verifyBody } from "../../shared/utilities/sig.mjs";
import { verifyIdToken } from "../../integration/portal/oidc.mjs";
import { OidcProvider } from "../../tools/portal-simulator/oidc-provider.mjs";
import { cidrMatch } from "../../integration/security/abuse.mjs";
import { scrub, findPii } from "../../shared/utilities/scrub.mjs";
import { buildRoleMaps, resolvePortalRole } from "../../integration/authentication/role-table.mjs";
import { resolveLink } from "../../integration/links/links.mjs";
import { timetableIcs } from "../../integration/dashboard/dashboard.mjs";
import { seedStore } from "../helpers/seed.mjs";

const SEED = +(process.env.MAU_FUZZ_SEED || 20261106);
let a = SEED >>> 0;
const rnd = () => {
  a |= 0;
  a = (a + 0x6d2b79f5) | 0;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const enc = (x) => encodeURIComponent(String(x).toWellFormed()); // a lone surrogate cannot be URL-encoded; the CLIENT would throw, not the gateway
const pick = (xs) => xs[Math.floor(rnd() * xs.length)],
  int = (n) => Math.floor(rnd() * n);
const WEIRD = [
  "",
  " ",
  "a",
  "0",
  "-1",
  "1e999",
  "null",
  "undefined",
  "__proto__",
  "constructor",
  "../../etc/passwd",
  "%00",
  "%zz",
  "\u0000",
  "\uD800",
  "😀",
  "<script>alert(1)</script>",
  "' OR 1=1 --",
  "\r\nX-Injected: 1",
  "a".repeat(5000),
  '{"a":',
  "[[[[[[[[[[",
  "${7*7}",
  "%",
  "%%",
  "\\",
  "/",
  "//",
  "A".repeat(70) + "." + "B".repeat(70),
];
const str = () =>
  rnd() < 0.4
    ? pick(WEIRD)
    : Array.from({ length: int(40) }, () => String.fromCharCode(32 + int(95))).join("");
function value(depth = 0) {
  const k = int(depth > 3 ? 6 : 9);
  return [
    () => null,
    () => rnd() < 0.5,
    () => int(1e6) - 5e5,
    () => rnd() * 1e12,
    str,
    () => pick([NaN, Infinity, -0]),
    () => Array.from({ length: int(5) }, () => value(depth + 1)),
    () => Object.fromEntries(Array.from({ length: int(6) }, () => [str(), value(depth + 1)])),
    () => ({ __proto__: null, [pick(WEIRD)]: value(depth + 1) }),
  ][k]();
}
const N = +(process.env.MAU_FUZZ_CASES || 3000);

test(`INT-186: the contract validator never throws on ${N} random values per schema, and every valid example still passes`, () => {
  let calls = 0;
  for (const [name, schema] of Object.entries(ALL))
    for (let i = 0; i < N / 4; i++) {
      const v = value();
      let r;
      try {
        r = validate(schema, v);
      } catch (e) {
        assert.fail(`${name} threw ${e.message} on ${JSON.stringify(v)?.slice(0, 100)}`);
      }
      assert.ok(Array.isArray(r));
      calls++;
    }
  const dir = join(ROOT, "tools/contract-kit/examples/valid");
  for (const f of readdirSync(dir)) {
    const ex = JSON.parse(readFileSync(join(dir, f), "utf8"));
    assert.deepEqual(validate(ALL["event-envelope"], ex), [], f);
    for (let i = 0; i < 60; i++) {
      const m = JSON.parse(JSON.stringify(ex)),
        path = [];
      let node = m;
      while (node && typeof node === "object" && rnd() < 0.8) {
        const ks = Object.keys(node);
        if (!ks.length) break;
        const k = pick(ks);
        path.push(k);
        if (rnd() < 0.3 || typeof node[k] !== "object") {
          node[k] = value();
          break;
        }
        node = node[k];
      }
      assert.doesNotThrow(() => validate(ALL["event-envelope"], m));
    }
  }
  assert.ok(calls > 1000);
});
test(`INT-186: HS256 tokens: a valid token verifies; EVERY single-character change is rejected; ${N} garbage strings never throw anything uncontrolled`, () => {
  const secret = "fuzz-secret-".padEnd(40, "k"),
    now = Date.now(),
    tok = signJwt({ sub: "u", iss: "i", aud: "a", exp: Math.floor(now / 1000) + 600 }, secret),
    opts = { issuer: "i", audience: "a", now };
  assert.equal(verifyJwt(tok, secret, opts).sub, "u");
  let accepted = 0;
  for (let i = 0; i < tok.length; i++)
    for (const ch of ["A", "b", "9", "-", "_"]) {
      if (tok[i] === ch) continue;
      const bad = tok.slice(0, i) + ch + tok.slice(i + 1);
      try {
        verifyJwt(bad, secret, opts);
        accepted++;
      } catch (e) {
        assert.ok(
          e.status === 401 ||
            e.name === "HttpError" ||
            /token|signature|expired|issuer|audience|malformed/i.test(e.message),
          `uncontrolled: ${e.message}`,
        );
      }
    }
  assert.equal(accepted, 0, "a mutated token was accepted");
  for (let i = 0; i < N; i++) {
    const g = rnd() < 0.5 ? str() : `${str()}.${str()}.${str()}`;
    try {
      verifyJwt(g, secret, opts);
      assert.fail(`garbage accepted: ${g.slice(0, 40)}`);
    } catch (e) {
      assert.ok(
        !(e instanceof TypeError) && !(e instanceof RangeError),
        `uncontrolled ${e.name}: ${e.message}`,
      );
    }
  }
  for (const alg of ["none", "HS512", "RS256"]) {
    const h = Buffer.from(JSON.stringify({ alg, typ: "JWT" })).toString("base64url"),
      p = tok.split(".")[1];
    assert.throws(
      () => verifyJwt(`${h}.${p}.${tok.split(".")[2]}`, secret, opts),
      undefined,
      `alg ${alg}`,
    );
  }
});
test(`INT-186: HMAC request signatures: valid verifies; any change to body, timestamp or signature fails; ${N} random header sets never throw`, () => {
  const secret = "fuzz-hmac-".padEnd(40, "h"),
    body = JSON.stringify({ a: 1, b: "two" }),
    s = signBody(secret, body),
    ok = verifyBody(secret, s, body);
  assert.ok(ok.ok);
  for (let i = 0; i < body.length; i++)
    assert.equal(
      verifyBody(secret, s, body.slice(0, i) + (body[i] === "x" ? "y" : "x") + body.slice(i + 1))
        .ok,
      false,
    );
  for (let i = 0; i < s.signature.length; i++)
    assert.equal(
      verifyBody(
        secret,
        {
          ...s,
          signature:
            s.signature.slice(0, i) +
            (s.signature[i] === "0" ? "1" : "0") +
            s.signature.slice(i + 1),
        },
        body,
      ).ok,
      false,
    );
  for (const d of [1, -1, 301, -301, 86400])
    assert.equal(
      verifyBody(secret, { ...s, timestamp: String(Number(s.timestamp) + d) }, body).ok,
      Math.abs(d) <= 300 ? false : false,
      "changing the timestamp breaks the signature",
    );
  for (let i = 0; i < N; i++)
    assert.doesNotThrow(() =>
      verifyBody(
        rnd() < 0.1 ? "" : secret,
        { timestamp: rnd() < 0.5 ? str() : String(int(2e9)), signature: str() },
        str(),
      ),
    );
});
test(`INT-186: ID-token validation: ${N} mutated and random tokens are never accepted and never throw an uncontrolled error`, async () => {
  const P = new OidcProvider({ clientId: "c", users: { u: { sub: "s1", claims: {} } } });
  await P.listen();
  const jwks = { keys: P.keys.map((k) => k.jwk) },
    o = { jwks, issuer: P.issuer, clientId: "c", nonce: "N" };
  try {
    const tok = P.idToken(P.users.u, "N");
    assert.equal(verifyIdToken(tok, o).sub, "s1");
    let accepted = 0;
    for (let i = 0; i < N; i++) {
      let t = tok;
      const k = int(4);
      if (k === 0) {
        const p = int(t.length);
        t = t.slice(0, p) + pick(["A", ".", "-", "=", ""]) + t.slice(p + 1);
      } else if (k === 1)
        t = t
          .split(".")
          .map((x) => (rnd() < 0.3 ? str() : x))
          .join(".");
      else if (k === 2) t = str();
      else t = t.slice(0, int(t.length));
      if (t === tok) continue;
      try {
        verifyIdToken(t, o);
        accepted++;
      } catch (e) {
        assert.ok(e.status === 401, `uncontrolled ${e.name}: ${e.message}`);
      }
    }
    assert.equal(accepted, 0);
  } finally {
    await P.close();
  }
});
test(`INT-186: small parsers and projections are total: CIDR matching, scrubbing, role maps, deep links and the calendar writer, ${N} random inputs each`, () => {
  for (let i = 0; i < N; i++) {
    assert.doesNotThrow(() => cidrMatch(str(), str()));
    const o = value(),
      r = scrub(o);
    assert.ok(r !== undefined || o === undefined);
    const t = `x ${str()} a.b@c.org ${str()}`;
    assert.deepEqual(findPii(scrub(t)), [], "no e-mail survives scrubbing");
  }
  for (let i = 0; i < N; i++) {
    const k = str();
    let r;
    assert.doesNotThrow(() => {
      r = resolvePortalRole(k, rnd() < 0.5 ? {} : { hod: "student" });
    });
    if (r)
      assert.ok(
        [
          "student",
          "trainer",
          "assessor",
          "institution_admin",
          "platform_admin",
          "qa",
          "employer_supervisor",
        ].includes(r.vbl),
      );
  }
  for (const bad of ["__proto__", "A B", "../x", "", "Upper", "1abc"])
    assert.throws(() => buildRoleMaps({ [bad]: "student" }));
  assert.equal({}.polluted, undefined);
  assert.equal(resolvePortalRole("toString"), null, "inherited names are not roles");
  assert.equal(buildRoleMaps({ constructor: "student" }).portalToVbl.constructor, "student");
  assert.equal(Object.keys({}).length, 0);
  for (let i = 0; i < N; i++) {
    const q = { lab: pick(["vbl", "vtl", str()]), service: str(), page: str(), id: str() };
    try {
      const r = resolveLink(q);
      assert.match(r.path, /^\/(app|vtl\/)/);
      assert.ok(!r.path.startsWith("//") && !/[\r\n\s]/.test(r.path), r.path);
    } catch (e) {
      assert.equal(e.status, 400, `uncontrolled: ${e.message}`);
    }
  }
  const S = seedStore();
  for (let i = 0; i < 150; i++) {
    const title = str() + pick(["\r\n", ";", ",", "\\", "", "\n"]) + str();
    S.store.run(
      "INSERT INTO records(kind,rkey,institution_code,unified_id,source,payload,created_at) VALUES ('timetable',?,?,NULL,'portal',?,'t')",
      `fz${i}`,
      "DEMO",
      JSON.stringify({
        timetable_id: `F${i}`,
        title,
        starts_at: "2030-01-01T08:00:00Z",
        ends_at: "2030-01-01T09:00:00Z",
        cohort_id: "C1",
        status: "scheduled",
      }),
    );
  }
  const ics = timetableIcs(S.store, S.student);
  assert.ok(
    !/[^\r]\n/.test(ics) && !/\r[^\n]/.test(ics),
    "only CRLF line breaks, so no title can inject a property",
  );
  for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75);
  assert.equal(
    (ics.match(/^BEGIN:VEVENT$/gm) || []).length,
    (ics.match(/^END:VEVENT$/gm) || []).length,
  );
  assert.ok(!/^X-INJECTED/m.test(ics.replace(/\r\n /g, "")));
});
test(`INT-186: the router answers ${Math.min(N, 1500)} random requests with a client error or success, never a 5xx, and is still alive afterwards`, async () => {
  const L = await startLite({
    env: { MAU_LOGIN_RATE: "100000", MAU_API_RATE: "100000", MAU_INGEST_RATE: "100000" },
  });
  L.addIdentity("mp_f");
  try {
    const ENDPOINTS = [
        "auth/login",
        "auth/portal-sso",
        "auth/handoff",
        "auth/handoff/redeem",
        "auth/step-up",
        "auth/oidc/start",
        "auth/oidc/callback",
        "events",
        "ingest/vbl",
        "ingest/vbl-secret",
        "identities",
        "subscriptions",
        "me",
        "me/dashboard",
        "me/timeline",
        "search",
        "links/resolve",
        "links/unit/",
        "subjects/",
        "audit/export",
        "sessions/revoke",
        "admin/reload",
        "roles/table",
        "dead-letters",
        "poller/vtl/cursor",
      ],
      METHODS = ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"],
      codes = {};
    for (let i = 0; i < Math.min(N, 1500); i++) {
      let path = `/api/v1/integration/${pick(ENDPOINTS)}${rnd() < 0.5 ? enc(str()) : ""}`;
      if (rnd() < 0.3) path += `?${enc(str())}=${enc(str())}`;
      if (rnd() < 0.05)
        path = pick([
          "/",
          "/platform/",
          "/platform/%zz",
          "/platform/../../etc/passwd",
          "/platform//",
          "/%00",
          "/platform/go?lab=%zz",
          "/health/live?x=%zz",
        ]);
      const headers = {
        ...(rnd() < 0.5
          ? {
              "Content-Type": pick([
                "application/json",
                "text/plain",
                str().replace(/[^\x20-\x7e]/g, ""),
              ]),
            }
          : {}),
        ...(rnd() < 0.3 ? { Authorization: `Bearer ${str().replace(/[^\x20-\x7e]/g, "")}` } : {}),
        ...(rnd() < 0.2 ? { "X-Mau-Source": pick(["vbl", "vtl", "portal", "x"]) } : {}),
        ...(rnd() < 0.2 ? { "X-Request-Id": str().replace(/[^\x20-\x7e]/g, "") } : {}),
      };
      const method = pick(METHODS),
        raw =
          method === "GET" || method === "HEAD" || method === "OPTIONS"
            ? undefined
            : rnd() < 0.5
              ? JSON.stringify(value())
              : str();
      let r;
      try {
        r = await L.call(path, { method, headers, raw });
      } catch (e) {
        if (/Invalid|header|URL/i.test(e.message)) continue;
        throw e;
      } // the CLIENT refused to send a malformed header: nothing reached the gateway
      // a bearer token makes the gateway ask VBL who it is; with VBL down (lite gateway) a 503 is legitimate
      codes[r.status] = (codes[r.status] || 0) + 1;
      assert.ok(
        r.status < 500 ||
          (r.status === 503 && (method === "HEAD" || /vbl|vtl|unavailable/i.test(r.text))),
        `${method} ${path.slice(0, 80)} -> ${r.status} ${r.text.slice(0, 120)}`,
      );
    }
    assert.equal((await L.call("/health/live")).status, 200, "still alive");
    assert.ok(L.gw.audit.verify().ok);
    console.log(`# router fuzz status codes: ${JSON.stringify(codes)}`);
  } finally {
    await L.stop();
  }
});
