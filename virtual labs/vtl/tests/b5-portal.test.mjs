// Batch 5: PTL-301, PTL-302, PTL-303 (+ PTL-202 signature path).
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import crypto from "node:crypto";
import { call, mkStore, ctxFor } from "./helpers.mjs";
import {
  signJwt,
  publicJwk,
  JwksCache,
  verifyJwtSignature,
  decodeJwt,
  fetchJwks,
} from "../core/lib/jwt.mjs";
const rsa = () => crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }),
  now = Math.floor(Date.now() / 1000);
test("PTL-303 self-test: valid token accepted; tampering, wrong key, alg=none, HMAC confusion, unknown kid and disallowed alg all rejected; rotation accepted", async () => {
  const r = await call("PTL-303");
  assert.equal(r.allBehavioursCorrect, true);
  assert.equal(r.cases.validToken, "ACCEPTED");
  assert.match(r.cases.tamperedPayload, /signature verification failed/);
  assert.match(r.cases.algNone, /not accepted/);
  assert.match(r.cases.hmacConfusion, /not accepted/);
  assert.match(r.cases.unknownKid, /no key with kid "k2"/);
  assert.equal(r.cases.afterKeyRotation, "ACCEPTED");
  assert.match(r.cases.disallowedAlgorithm, /not in the allowed list/);
});
test("PTL-303 real tokens: RS256/RS384/ES256 verify with their own JWK; bit-flipped signature fails; key without kid works only when it is the single key", () => {
  const k = rsa(),
    e = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" }),
    claims = { sub: "x", exp: now + 60 };
  assert.equal(
    verifyJwtSignature(signJwt(claims, k.privateKey, { kid: "a" }), {
      keys: [publicJwk(k.publicKey, "a")],
    }).payload.sub,
    "x",
  );
  assert.equal(
    verifyJwtSignature(
      signJwt(claims, k.privateKey, { kid: "a", alg: "RS384" }),
      { keys: [publicJwk(k.publicKey, "a")] },
      { algs: ["RS384"] },
    ).alg,
    "RS384",
  );
  assert.equal(
    verifyJwtSignature(
      signJwt(claims, e.privateKey, { kid: "e", alg: "ES256" }),
      { keys: [publicJwk(e.publicKey, "e")] },
      { algs: ["ES256"] },
    ).kid,
    "e",
  );
  const tok = signJwt(claims, k.privateKey, { kid: "a" }),
    parts = tok.split("."),
    sig = Buffer.from(parts[2], "base64url");
  sig[5] ^= 1;
  assert.throws(
    () =>
      verifyJwtSignature(`${parts[0]}.${parts[1]}.${sig.toString("base64url")}`, {
        keys: [publicJwk(k.publicKey, "a")],
      }),
    /signature verification failed/,
  );
  const nokid = signJwt(claims, k.privateKey);
  assert.ok(verifyJwtSignature(nokid, { keys: [publicJwk(k.publicKey, undefined)] }));
  assert.throws(
    () =>
      verifyJwtSignature(nokid, {
        keys: [publicJwk(k.publicKey, "a"), publicJwk(rsa().publicKey, "b")],
      }),
    /no kid/,
  );
  assert.throws(() => decodeJwt("a.b"), /not a JWT/);
});
test("PTL-303 JWKS over HTTP: cached, refetched once on key rotation (rate-limited), https/SSRF rules enforced, bad responses are errors", async () => {
  const k1 = rsa(),
    k2 = rsa();
  let served = { keys: [publicJwk(k1.publicKey, "k1")] },
    hits = 0,
    mode = "ok";
  const srv = http.createServer((q, s) => {
    hits++;
    if (mode === "500") {
      s.statusCode = 500;
      return s.end();
    }
    if (mode === "junk") return s.end('{"nope":1}');
    s.setHeader("content-type", "application/json");
    s.end(JSON.stringify(served));
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${srv.address().port}/jwks`;
  try {
    let t = 1000;
    const cache = new JwksCache({ ttlMs: 600000, minRefetchMs: 30000, now: () => t }),
      o = { allowInsecureLocal: true };
    const t1 = signJwt({ sub: "a" }, k1.privateKey, { kid: "k1" });
    assert.equal((await cache.verify(t1, url, o)).keySource, "network");
    assert.equal((await cache.verify(t1, url, o)).keySource, "cache");
    assert.equal(hits, 1);
    served = { keys: [publicJwk(k1.publicKey, "k1"), publicJwk(k2.publicKey, "k2")] };
    const t2 = signJwt({ sub: "b" }, k2.privateKey, { kid: "k2" });
    await assert.rejects(() => cache.verify(t2, url, o), /no key with kid "k2"/);
    assert.equal(hits, 1, "refetch must be rate-limited (30 s)");
    t += 31000;
    assert.equal((await cache.verify(t2, url, o)).keySource, "network after kid miss");
    assert.equal(hits, 2);
    await assert.rejects(() => fetchJwks(url), /https|private/);
    await assert.rejects(() => fetchJwks("ftp://x/y"), /https/);
    await assert.rejects(() => fetchJwks("https://10.0.0.5/jwks"), /private address/);
    mode = "500";
    await assert.rejects(() => fetchJwks(url, o), /HTTP 500/);
    mode = "junk";
    await assert.rejects(() => fetchJwks(url, o), /not a JWKS/);
  } finally {
    srv.close();
  }
});
test("PTL-303 service on a supplied token, and PTL-202 now verifies the signature before it trusts claims", async () => {
  const k = rsa(),
    other = rsa(),
    NS = "https://purl.imsglobal.org/spec/lti/claim/",
    claims = {
      iss: "https://portal.college.example",
      aud: "vtl-tool-client",
      sub: "u-7731",
      exp: 1893456000,
      iat: 1893455700,
      nonce: "n-sig-1",
      [NS + "message_type"]: "LtiResourceLinkRequest",
      [NS + "version"]: "1.3.0",
      [NS + "deployment_id"]: "dep-1",
      [NS + "target_link_uri"]: "https://vtl.college.example/launch",
      [NS + "resource_link"]: { id: "rl-55" },
      [NS + "roles"]: ["http://purl.imsglobal.org/vocab/lis/v2/membership#Instructor"],
    };
  const tok = signJwt(claims, k.privateKey, { kid: "p1" }),
    jwks = { keys: [publicJwk(k.publicKey, "p1")] };
  const v = await call("PTL-303", { token: tok, jwks });
  assert.equal(v.signatureValid, true);
  assert.equal(v.subject, "u-7731");
  const ok = await call("PTL-202", { idToken: tok, jwks });
  assert.equal(ok.verdict, "ACCEPT CLAIMS");
  assert.equal(ok.mappedVtlRole, "trainer");
  assert.equal(ok.signature.verified, true);
  assert.equal(ok.limitation, null);
  const forged = await call("PTL-202", {
    idToken: signJwt(claims, other.privateKey, { kid: "p1" }),
    jwks,
  });
  assert.equal(forged.verdict, "REJECT LAUNCH");
  assert.match(forged.errors[0], /signature/);
  assert.equal(forged.mappedVtlRole, null);
  const bad = await call("PTL-303", {
    token: tok,
    jwks: { keys: [publicJwk(other.publicKey, "p1")] },
  });
  assert.equal(bad.signatureValid, false);
  const nokeys = await call("PTL-303", { token: tok });
  assert.equal(nokeys.signatureValid, false);
  assert.match(nokeys.reason, /inline jwks or a jwksUrl/);
});
// ---------------- PTL-301 ----------------
import {
  pushEvents,
  handshake,
  freshState,
  replayDead,
  lag,
  COOLDOWN_MS,
  checkTarget,
} from "../core/lib/portalclient.mjs";
import { verifyRequest } from "../core/portal.mjs";
import { emit, listEvents } from "../core/events.mjs";
const mkPortal = async (secret, behave) => {
  const got = [],
    hits = [];
  const srv = http.createServer((q, s) => {
    let b = "";
    q.on("data", (c) => {
      b += c;
    });
    q.on("end", () => {
      const v = verifyRequest({
        secret,
        ts: q.headers["x-vtl-timestamp"],
        sig: q.headers["x-vtl-signature"],
        method: q.method,
        path: q.url,
        body: b,
      });
      hits.push({ ok: v.ok, idem: q.headers["idempotency-key"] });
      if (!v.ok) {
        s.statusCode = 401;
        return s.end("bad sig");
      }
      const code = behave(hits.length, b ? JSON.parse(b) : null);
      s.statusCode = code;
      if (code < 300 && b) got.push(...JSON.parse(b).events.map((e) => e.seq));
      s.end(code === 400 ? "rejected payload" : code === 200 ? '{"ok":true}' : "x");
    });
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  return {
    url: `http://127.0.0.1:${srv.address().port}`,
    got,
    hits,
    close: () =>
      new Promise((ok) => {
        srv.close(ok);
        srv.closeAllConnections?.();
      }),
  };
};
const seed = (st, n) => {
  for (let k = 1; k <= n; k++)
    emit(st, k % 5 === 0 ? "internal.debug" : "submission.create", { k });
};
const O = (st, state, p, extra = {}) => ({
  store: st,
  state,
  baseUrl: p.url,
  secret: "s3",
  allowInsecureLocal: true,
  batchSize: 3,
  maxBatches: 20,
  ...extra,
});
test("PTL-301 delivery: ordered, signed, idempotent batches; unpublished event types are skipped but the cursor passes them; nothing duplicated on a second run", async () => {
  const st = mkStore(),
    state = freshState();
  seed(st, 11);
  const p = await mkPortal("s3", () => 200);
  try {
    const r = await pushEvents(O(st, state, p));
    assert.equal(r.sent, 9);
    assert.deepEqual(p.got, [1, 2, 3, 4, 6, 7, 8, 9, 11]);
    assert.ok(p.hits.every((h) => h.ok && /^[0-9a-f]{16}$/.test(h.idem)));
    assert.equal(state.cursor, 11);
    assert.equal(state.delivered, 9);
    assert.equal(lag(st, state).behind, 0);
    assert.equal((await pushEvents(O(st, state, p))).sent, 0);
    assert.equal(p.got.length, 9);
    emit(st, "certificate.issued", { id: 1 });
    assert.equal((await pushEvents(O(st, state, p))).sent, 1);
    assert.deepEqual(p.got.at(-1), 12);
    const bad = await pushEvents(O(st, freshState(), p, { secret: "wrong" }));
    assert.equal(bad.stopped, "authentication");
    assert.equal(bad.sent, 0);
  } finally {
    await p.close();
  }
});
test("PTL-301 resilience: 503 retried without loss, circuit opens after 5 failures and waits, half-open trial recovers, 409 duplicate accepted, 4xx dead-lettered after 3 tries then replayable, https/private rules", async () => {
  const st = mkStore(),
    state = freshState();
  seed(st, 6);
  let mode = 503;
  const p = await mkPortal("s3", () => (mode === "dup" ? 409 : mode));
  let now = Date.now();
  try {
    for (let k = 0; k < 4; k++) {
      const r = await pushEvents(O(st, state, p, { now: now + k }));
      assert.equal(r.stopped, "portal unavailable");
      assert.equal(state.circuit.state, "closed");
    }
    assert.equal(state.cursor, 0, "no loss while failing");
    const r5 = await pushEvents(O(st, state, p, { now: now + 5 }));
    assert.equal(state.circuit.state, "open");
    assert.match(r5.log.join(), /circuit opened/);
    const hitsBefore = p.hits.length,
      w = await pushEvents(O(st, state, p, { now: now + 60000 }));
    assert.match(w.skipped, /circuit open/);
    assert.equal(p.hits.length, hitsBefore, "open circuit sends nothing");
    mode = 200;
    const rec = await pushEvents(O(st, state, p, { now: now + COOLDOWN_MS + 10 }));
    assert.match(rec.log[0], /half-open/);
    assert.equal(rec.sent, 5);
    assert.equal(state.circuit.state, "closed");
    assert.equal(state.consecutiveFailures, 0);
    mode = "dup";
    mode = 409;
    seed(st, 2);
    const d = await pushEvents(O(st, state, p));
    assert.match(d.log[0], /already known/);
    assert.equal(state.cursor, 8);
    mode = 400;
    seed(st, 2);
    const s400 = await pushEvents(O(st, state, p));
    assert.equal(s400.stopped, "portal refused batch");
    await pushEvents(O(st, state, p));
    const dead = await pushEvents(O(st, state, p));
    assert.equal(state.deadLetters.length, 1);
    assert.match(dead.log.join(), /dead-lettered/);
    assert.equal(state.cursor, 10);
    const back = state.deadLetters[0].fromSeq;
    mode = 200;
    assert.equal(replayDead(state), 1);
    assert.equal(state.cursor, back - 1);
    assert.equal((await pushEvents(O(st, state, p))).sent, 2);
    const dh = await handshake({
      baseUrl: p.url,
      secret: "s3",
      allowInsecureLocal: true,
      now: Date.now(),
    });
    assert.equal(dh.ok, true);
    assert.equal(
      (await handshake({ baseUrl: p.url, secret: "nope", allowInsecureLocal: true })).ok,
      false,
    );
  } finally {
    await p.close();
  }
  assert.throws(() => checkTarget("http://portal.school.ac.ke"), /requires https/);
  assert.throws(() => checkTarget("https://192.168.1.10"), /private address/);
  assert.ok(checkTarget("https://192.168.1.10", { allowPrivate: true }));
  assert.throws(() => checkTarget("https://u:p@portal.example"), /credentials/);
  assert.throws(() => checkTarget("not a url"), /valid URL/);
  assert.ok(checkTarget("https://portal.school.ac.ke"));
  const down = await pushEvents(O(st, freshState(), { url: "http://127.0.0.1:1" }));
  assert.equal(down.stopped, "portal unavailable");
  assert.match(down.log[0], /network/);
});
test("PTL-301 service: rehearsal proves ordered exactly-once delivery across an outage with signature checking; status/replay/reset/handshake; staff only", async () => {
  const r = await call("PTL-301");
  assert.equal(r.rehearsal, true);
  assert.equal(r.handshake.ok, true);
  assert.equal(r.handshakeWithWrongSecret.ok, false);
  assert.equal(r.inOrderNoDuplicates, true);
  assert.equal(r.delivered, 7);
  assert.deepEqual(r.portalReceivedSeqs, [1, 2, 3, 4, 5, 6, 7]);
  assert.match(r.steps[0].log.join(), /accepted/);
  assert.match(r.steps[1].log.join(), /HTTP 503/);
  const st = mkStore(),
    c = ctxFor(st, "admin1", "admin");
  assert.equal((await call("PTL-301", { action: "status" }, c)).configured, false);
  const p = await mkPortal(
    process.env.VTL_PORTAL_SECRET || process.env.VTL_SECRET || "dev-secret-change-me",
    () => 200,
  );
  try {
    emit(st, "submission.create", { a: 1 });
    emit(st, "job.run", {});
    const run = await call("PTL-301", { baseUrl: p.url, allowInsecureLocal: "yes" }, c);
    assert.equal(run.sent, 2);
    assert.equal(run.behind, 0);
    assert.equal(
      (await call("PTL-301", { action: "handshake", baseUrl: p.url, allowInsecureLocal: "yes" }, c))
        .ok,
      true,
    );
    assert.equal((await call("PTL-301", { action: "status" }, c)).delivered, 2);
    assert.equal((await call("PTL-301", { action: "replay" }, c)).replayed, 0);
    assert.equal((await call("PTL-301", { action: "reset" }, c)).reset, true);
    await assert.rejects(
      () => call("PTL-301", { baseUrl: "http://example.com" }, c),
      /requires https/,
    );
    await assert.rejects(
      () => call("PTL-301", {}, ctxFor(st, "student1", "student")),
      /Admin only/,
    );
  } finally {
    await p.close();
  }
  void listEvents;
});
