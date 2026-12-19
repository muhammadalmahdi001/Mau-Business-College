// INT-162..INT-170 on a lite gateway (no labs): abuse protection, replay policy, request ids, live reload, rate store, proxy pooling, metrics.
// Also covers: INT-178 (the metrics v2 counters are asserted in the replay/abuse tests).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { startLite, envelope } from "../helpers/lite.mjs";
import { Store } from "../../integration/identity-mapping/store.mjs";

let L;
before(async () => {
  L = await startLite({
    env: {
      MAU_SIZE_AUTH: "2048",
      MAU_BODY_TIMEOUT_MS: "400",
      MAU_INSTITUTION_INGEST_RATE: "3",
      MAU_NONCE_MAX: "40",
      MAU_METRICS_TOKEN: "m".repeat(32),
      MAU_SOURCE_ALLOWLIST: '{"vtl":["10.9.9.0/24"]}',
      MAU_REPLAY_WINDOW_SEC: "60",
    },
  });
  L.addIdentity("mp_x");
});
after(async () => {
  await L.stop();
});
const note = (n, extra = {}) =>
  envelope(
    "notification.created",
    {
      dedupe_key: `k-${n}-${Math.random().toString(36).slice(2)}`,
      unified_id: "mp_x",
      title: "hello",
    },
    { inst: "DEMO", ...extra },
  );

test("INT-163: a login body over its size class is refused with 413 before it is parsed; bigger classes still work", async () => {
  const big = await L.call("/api/v1/integration/auth/login", {
    method: "POST",
    raw: JSON.stringify({ email: "a@b.co", password: "x".repeat(5000) }),
    headers: { "Content-Type": "application/json" },
  });
  assert.equal(big.status, 413);
  assert.equal(big.json.limit_bytes, 2048);
  const ok = await L.publish("vbl", note(1));
  assert.equal(ok.status, 202, JSON.stringify(ok.json));
});
test("INT-163: a body that trickles in too slowly is cut off with 408", async () => {
  const r = await L.rawHttp({
    path: "/api/v1/integration/auth/login",
    method: "POST",
    headers: { "Content-Type": "application/json", "Content-Length": "60" },
    chunks: ['{"email":', '"a@b.co",'],
    delayMs: 700,
  }).catch((e) => ({ status: "reset", text: e.code }));
  assert.ok(r.status === 408 || r.status === "reset", `got ${r.status}`);
  if (r.status === 408) assert.match(r.text, /body_timeout/);
});
test("INT-163: a source with an allow-list is refused from any other address, before its body is read; sources without one are unaffected", async () => {
  const e = envelope(
    "notification.created",
    { dedupe_key: "z1", unified_id: "mp_x", title: "t" },
    { source: "vtl" },
  );
  const r = await L.publish("vtl", e);
  assert.equal(r.status, 403);
  assert.equal(r.json.code, "source_address_refused");
  assert.ok(L.gw.audit.list({ action: "event.source_address_refused" }).length >= 1);
  assert.equal((await L.publish("vbl", note(2))).status, 202);
});
test("INT-163: one institution flooding the ingest hits its own quota while another institution is unaffected", async () => {
  L.addIdentity("mp_y", "OTHER");
  const codes = [];
  for (let i = 0; i < 6; i++) codes.push((await L.publish("vbl", note(10 + i))).status);
  assert.ok(codes.includes(429), `quota not enforced: ${codes}`);
  const o = await L.publish(
    "vbl",
    envelope(
      "notification.created",
      { dedupe_key: "o1", unified_id: "mp_y", title: "t" },
      { inst: "OTHER" },
    ),
  );
  assert.equal(o.status, 202, "another institution is not starved");
  L.gw.reload({ MAU_INSTITUTION_INGEST_RATE: "0" });
  assert.equal(L.gw.cfg.abuse.institutionIngestPerMin, 0, "the quota can be switched off live");
});
test("INT-164: a stale timestamp is refused with the sender's clock skew, and replays and a full replay store fail closed", async () => {
  const stale = await L.publish(
    "portal",
    envelope("service.health", { service: "vbl", status: "up" }, { source: "portal" }),
    { ts: Math.floor(Date.now() / 1000) - 400 },
  );
  assert.equal(stale.status, 401);
  assert.ok(
    stale.json.skew_sec <= -390 && stale.json.skew_sec >= -410,
    `skew ${stale.json.skew_sec}`,
  );
  assert.match(stale.json.hint, /60 seconds/);
  const s = L.signed(
    "portal",
    envelope("service.health", { service: "vbl", status: "up" }, { source: "portal" }),
  );
  const first = await L.call("/api/v1/integration/events", {
      method: "POST",
      headers: s.headers,
      raw: s.body,
    }),
    again = await L.call("/api/v1/integration/events", {
      method: "POST",
      headers: s.headers,
      raw: s.body,
    });
  assert.equal(first.status, 202);
  assert.equal(again.status, 409);
  assert.equal(again.json.code, "replay_detected");
  const m = await L.call("/metrics", { token: "m".repeat(32) });
  assert.match(m.text, /mau_event_rejected_total\{reason="timestamp"\} 1/);
  assert.match(m.text, /mau_event_rejected_total\{reason="replay"\} 1/);
  assert.match(m.text, /mau_abuse_refused_total\{kind="too_large"\}/);
  assert.match(m.text, /mau_rate_limited_total\{limiter="institution"\}/);
  assert.match(m.text, /mau_replay_nonces \d+/);
  assert.match(m.text, /mau_audit_chain_ok 1/);
});
test("INT-164: the replay store has a hard cap and fails closed (503) instead of forgetting", async () => {
  const C = await startLite({ env: { MAU_NONCE_MAX: "12", MAU_METRICS_TOKEN: "m".repeat(32) } });
  try {
    let full = null;
    for (let i = 0; i < 30 && !full; i++) {
      const r = await C.publish(
        "portal",
        envelope("service.health", { service: "vtl", status: "up" }, { source: "portal" }),
      );
      if (r.status === 503) full = r;
    }
    assert.ok(full, "cap reached");
    assert.equal(full.json.code, "replay_store_full");
    assert.ok(C.gw.store.get("SELECT COUNT(*) n FROM nonces").n <= 12);
    assert.match(
      (await C.call("/metrics", { token: "m".repeat(32) })).text,
      /mau_event_rejected_total\{reason="replay_store_full"\}/,
    );
  } finally {
    await C.stop();
  }
});
test("INT-168: every response carries X-Request-Id; a safe inbound id is kept, an unsafe one is replaced", async () => {
  const a = await L.call("/health/live");
  assert.match(a.headers.get("x-request-id"), /^[0-9a-f-]{36}$/);
  const b = await L.call("/health/live", { headers: { "X-Request-Id": "trace-abc12345" } });
  assert.equal(b.headers.get("x-request-id"), "trace-abc12345");
  for (const bad of ["short", "has space in it!!", "x".repeat(100), "a;b<script>1234"]) {
    const c = await L.rawHttp({ path: "/health/live", headers: { "X-Request-Id": bad } });
    assert.notEqual(c.headers["x-request-id"], bad);
    assert.match(c.headers["x-request-id"], /^[A-Za-z0-9._-]{8,64}$/);
  }
});
test("INT-167: reload swaps an event secret with no restart: same port, old secret refused, new accepted, an open connection keeps working", async () => {
  const keep = new http.Agent({ keepAlive: true, maxSockets: 1 }),
    get = () =>
      new Promise((ok, no) => {
        let port = 0;
        const rq = http.get(
          { host: "127.0.0.1", port: L.port, path: "/health/live", agent: keep },
          (r) => {
            r.resume();
            r.on("end", () => ok(port));
          },
        );
        rq.on("socket", (s) => {
          port = s.localPort;
        });
        rq.on("error", no);
      });
  const p1 = await get();
  const oldBody = L.signed(
    "portal",
    envelope("service.health", { service: "vbl", status: "degraded" }, { source: "portal" }),
  );
  const fresh = "N".repeat(48),
    r = L.gw.reload({ MAU_EVENT_SECRET_PORTAL: fresh });
  assert.ok(r.changed.includes("MAU_EVENT_SECRET_PORTAL"));
  assert.ok(!JSON.stringify(r).includes(fresh));
  assert.equal(
    (
      await L.call("/api/v1/integration/events", {
        method: "POST",
        headers: oldBody.headers,
        raw: oldBody.body,
      })
    ).status,
    401,
    "the old secret is refused immediately",
  );
  assert.equal(
    (
      await L.publish(
        "portal",
        envelope("service.health", { service: "vbl", status: "degraded" }, { source: "portal" }),
        { secret: fresh },
      )
    ).status,
    202,
    "the new secret is accepted immediately",
  );
  assert.equal(await get(), p1, "the very same TCP connection still works: nothing was dropped");
  keep.destroy();
  assert.ok(L.gw.audit.verify().ok);
});
test("INT-167: an env file can carry the rotated secret and limits; limits apply to the live limiters", async () => {
  const f = join(L.dir, "rotate.env");
  writeFileSync(f, `MAU_EVENT_SECRET_VTL=${"V".repeat(48)}\nMAU_API_RATE=2\n`);
  L.gw.cfg.envFile = f;
  const r = L.gw.reload();
  L.gw.cfg.envFile = "";
  assert.ok(r.changed.includes("MAU_EVENT_SECRET_VTL"));
  assert.equal(L.gw.cfg.limits.apiPerMin, 2);
  assert.equal(L.gw.cfg.secrets.eventSources.vtl, "V".repeat(48));
  L.gw.reload({ MAU_API_RATE: "600" });
});
test("INT-170: pooled keep-alive connections to a lab are reused, the request id reaches the lab, and a connection the lab closes is retried once", async () => {
  let conns = 0,
    seen = [],
    dropNext = false;
  const lab = http.createServer((req, res) => {
    seen.push(req.headers["x-request-id"]);
    if (dropNext) {
      dropNext = false;
      req.socket.destroy();
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end('{"ok":true}');
  });
  lab.on("connection", () => conns++);
  await new Promise((ok) => lab.listen(0, "127.0.0.1", ok));
  const P = await startLite({ env: { MAU_VBL_PORT: String(lab.address().port) } });
  try {
    for (let i = 0; i < 8; i++)
      assert.equal(
        (await P.call("/api/v1/vbl/health", { headers: { "X-Request-Id": `rid-test-000${i}` } }))
          .status,
        200,
      );
    assert.ok(conns <= 2, `expected pooled connections, saw ${conns}`);
    assert.deepEqual(
      seen.filter((x) => x && x.startsWith("rid-test")).slice(0, 3),
      ["rid-test-0000", "rid-test-0001", "rid-test-0002"],
      "the request id is carried to the lab",
    );
    dropNext = true;
    const r = await P.call("/api/v1/vbl/health");
    assert.equal(r.status, 200, "one dropped pooled socket is transparently retried");
    const post = await P.call("/api/v1/vbl/x", { method: "POST", body: { a: 1 } });
    assert.equal(post.status, 200);
  } finally {
    await P.stop();
    lab.closeAllConnections();
    lab.close();
  }
  const Q = await startLite({ env: { MAU_PROXY_KEEPALIVE: "0" } });
  try {
    assert.equal(
      (await Q.call("/api/v1/vbl/health")).status,
      503,
      "pooling off: unchanged behaviour (lab down -> 503)",
    );
  } finally {
    await Q.stop();
  }
});
test("INT-165: two gateways sharing one database enforce one login limit", async () => {
  const mk = () =>
    startLite({ env: { MAU_RATE_STORE: "sqlite", MAU_LOGIN_RATE: "4", MAU_API_RATE: "1000" } });
  const A = await mk(),
    env = { ...A.gw.cfg };
  const { createGateway } = await import("../../integration/gateway/gateway.mjs");
  const e2 = {
    MAU_LOG_QUIET: "1",
    MAU_GATEWAY_PORT: "0",
    MAU_VBL_PORT: String(A.gw.cfg.vbl.port),
    MAU_VTL_PORT: String(A.gw.cfg.vtl.port),
    MAU_INTEGRATION_DB: A.gw.cfg.store.path,
    MAU_RATE_STORE: "sqlite",
    MAU_LOGIN_RATE: "4",
    MAU_API_RATE: "1000",
    MAU_VTL_PORTAL_JWT_SECRET: A.sec.jwt,
    MAU_VTL_PORTAL_SECRET: A.sec.portal,
    MAU_EVENT_SECRET_VBL: A.sec.vbl,
    MAU_EVENT_SECRET_VTL: A.sec.vtl,
    MAU_EVENT_SECRET_PORTAL: A.sec.por,
    MAU_VBL_WEBHOOK_SECRET: A.sec.hook,
    MAU_POLL_VTL: "0",
    MAU_HEALTH_INTERVAL_MS: "60000",
  };
  const B = createGateway({ env: e2, store: new Store(A.gw.cfg.store.path) });
  await B.start();
  const Bbase = `http://127.0.0.1:${B.server.address().port}`;
  try {
    const login = (base) =>
      fetch(`${base}/api/v1/integration/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "x@y.zz", password: "nope-nope-nope" }),
      }).then((r) => r.status);
    const codes = [];
    for (let i = 0; i < 6; i++) codes.push(await login(i % 2 ? Bbase : A.base));
    assert.ok(
      codes.slice(0, 4).every((c) => c !== 429),
      `first four allowed: ${codes}`,
    );
    assert.ok(
      codes.slice(4).every((c) => c === 429),
      `limit is shared between the two gateways: ${codes}`,
    );
  } finally {
    await B.stop();
    await A.stop();
  }
});
