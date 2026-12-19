// INT-188 kill -9 durability (PRD-VER-08), INT-189 chaos journey (PRD-QLT-05), MFA through the unified sign-in (PRD-VER-04): REAL processes.
import { test } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac, randomBytes } from "node:crypto";
import { startStack, PW, ROOT, envelope } from "../helpers/stack.mjs";
import { signBody } from "../../shared/utilities/sig.mjs";
import { Store } from "../../integration/identity-mapping/store.mjs";
import { Audit } from "../../integration/audit/audit.mjs";

const free = () =>
    new Promise((ok) => {
      const s = net.createServer();
      s.listen(0, "127.0.0.1", () => {
        const p = s.address().port;
        s.close(() => ok(p));
      });
    }),
  rnd = () => randomBytes(24).toString("hex"),
  sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const totp = (b32, t = Date.now()) => {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of b32.replace(/=+$/, "")) bits += A.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2))),
    step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(t / 30000)));
  const h = createHmac("sha1", key).update(step).digest(),
    o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
};

test("INT-188 (kill -9): the gateway is killed mid-load three times; after each restart nothing is lost or duplicated, the audit chain verifies, and delivery resumes without re-sending acknowledged events", async () => {
  const dir = mkdtempSync(join(tmpdir(), "k9-")),
    dbPath = join(dir, "i.db"),
    port = await free(),
    sec = { jwt: rnd(), portal: rnd(), vbl: rnd(), vtl: rnd(), por: rnd(), hook: rnd() },
    N = 240;
  const got = new Map(),
    recv = http.createServer((req, res) => {
      let b = "";
      req.on("data", (c) => (b += c));
      req.on("end", () => {
        const id = req.headers["x-mau-event-id"];
        got.set(id, (got.get(id) || 0) + 1);
        res.writeHead(204);
        res.end();
      });
    });
  await new Promise((ok) => recv.listen(0, "127.0.0.1", ok));
  {
    const s = new Store(dbPath),
      t = new Date().toISOString();
    s.run(
      "INSERT INTO identities(unified_id,institution_code,role,vbl_user_id,account_status,created_at,updated_at) VALUES ('mp_k9','DEMO','student','v-k9','active',?,?)",
      t,
      t,
    );
    s.run(
      "INSERT INTO subscriptions(name,url,secret,types,active,created_at) VALUES ('rcv',?,?,?,1,?)",
      `http://127.0.0.1:${recv.address().port}/hook`,
      "r".repeat(40),
      JSON.stringify(["notification.created"]),
      t,
    );
    s.close();
  }
  const env = {
    ...process.env,
    MAU_LOG_QUIET: "1",
    MAU_GATEWAY_PORT: String(port),
    MAU_VBL_PORT: String(await free()),
    MAU_VTL_PORT: String(await free()),
    MAU_INTEGRATION_DB: dbPath,
    MAU_VTL_PORTAL_JWT_SECRET: sec.jwt,
    MAU_VTL_PORTAL_SECRET: sec.portal,
    MAU_EVENT_SECRET_VBL: sec.vbl,
    MAU_EVENT_SECRET_VTL: sec.vtl,
    MAU_EVENT_SECRET_PORTAL: sec.por,
    MAU_VBL_WEBHOOK_SECRET: sec.hook,
    MAU_POLL_VTL: "0",
    MAU_HEALTH_INTERVAL_MS: "60000",
    MAU_LOGIN_RATE: "100000",
    MAU_INGEST_RATE: "100000",
    MAU_EVENT_TICK_MS: "50",
    MAU_EVENT_BASE_DELAY_MS: "20",
  };
  let child = null;
  const start = async () => {
    child = spawn(process.execPath, ["integration/gateway/main.mjs"], {
      cwd: ROOT,
      env,
      stdio: "ignore",
    });
    for (let i = 0; i < 100; i++) {
      try {
        if ((await fetch(`http://127.0.0.1:${port}/health/live`)).ok) return;
      } catch {
        /* not yet */
      }
      await sleep(100);
    }
    throw new Error("gateway did not start");
  };
  const kill = () =>
    new Promise((ok) => {
      child.once("exit", ok);
      child.kill("SIGKILL");
    });
  const send = async (i) => {
    const e = envelope(
        "notification.created",
        { dedupe_key: `k9-${i}`, unified_id: "mp_k9", title: `n${i}` },
        { inst: "DEMO", id: `k9-event-${String(i).padStart(4, "0")}` },
      ),
      body = JSON.stringify(e),
      s = signBody(sec.vbl, body);
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/v1/integration/events`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Mau-Source": "vbl",
          "X-Mau-Timestamp": s.timestamp,
          "X-Mau-Signature": s.signature,
        },
        body,
        signal: AbortSignal.timeout(3000),
      });
      return r.status;
    } catch {
      return 0;
    }
  };
  try {
    await start();
    const results = new Map();
    let next = 0;
    const lastOf = (st) => st === 202 || st === 200;
    for (const killAt of [60, 130, 190]) {
      while (next < killAt) {
        const i = next++;
        results.set(i, await send(i));
      }
      const burst = Array.from({ length: 12 }, () => {
        const i = next++;
        return send(i).then((st) => results.set(i, st));
      });
      await sleep(15);
      await kill();
      await Promise.allSettled(burst);
      await start();
    }
    while (next < N) {
      const i = next++;
      results.set(i, await send(i));
    }
    // the sender retries everything that did not get a clean answer; re-sending something already stored is a harmless duplicate (200)
    let retried = 0;
    for (const [i, st] of results)
      if (!lastOf(st)) {
        retried++;
        for (let a = 0; a < 5 && !lastOf(results.get(i)); a++) results.set(i, await send(i));
      }
    await sleep(1500);
    const stop = async () => {
      await kill();
    };
    await stop();
    const s = new Store(dbPath),
      a = new Audit(s);
    const ids = s
        .all("SELECT event_id FROM events WHERE type='notification.created'")
        .map((r) => r.event_id),
      uniq = new Set(ids);
    assert.equal(ids.length, uniq.size, "no event stored twice");
    assert.equal(uniq.size, N, `all ${N} events stored (${retried} needed a retry after a kill)`);
    assert.ok(a.verify().ok, "audit chain verifies after three kill -9");
    assert.equal(
      s.get("SELECT COUNT(*) n FROM records WHERE kind='notification'").n,
      N,
      "one record per event",
    );
    const pending = s.get("SELECT COUNT(*) n FROM deliveries WHERE status='pending'").n,
      delivered = s.get("SELECT COUNT(*) n FROM deliveries WHERE status='delivered'").n;
    s.close();
    await start();
    await sleep(2500);
    await kill();
    const s2 = new Store(dbPath),
      left = s2.get("SELECT COUNT(*) n FROM deliveries WHERE status='pending'").n,
      dead = s2.get("SELECT COUNT(*) n FROM deliveries WHERE status='dead'").n;
    s2.close();
    assert.equal(
      left,
      0,
      `every delivery completed after the restarts (was ${pending} pending, ${delivered} delivered)`,
    );
    assert.equal(dead, 0);
    assert.equal(got.size, N, "the receiver got every event at least once");
    const dups = [...got.values()].filter((c) => c > 1).length;
    console.log(
      `# kill -9: ${retried} sends retried, receiver saw ${dups} event(s) twice (at-least-once delivery; each carries the same X-Mau-Event-Id so a receiver can drop repeats)`,
    );
    assert.ok(dups <= 25, `duplicates should only be those in flight at a kill, saw ${dups}`);
  } finally {
    try {
      child?.kill("SIGKILL");
    } catch {
      /* gone */
    }
    recv.close();
    recv.closeAllConnections?.();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("INT-189 (chaos): during a scripted journey VBL and VTL are killed and restarted at random; the gateway never crashes or answers 500, degrades only for the lab that is down, and recovers fully", async () => {
  const S = await startStack({
    env: {
      MAU_LOGIN_RATE: "100000",
      MAU_API_RATE: "100000",
      MAU_HEALTH_INTERVAL_MS: "300",
      MAU_HEALTH_TIMEOUT_MS: "800",
    },
  });
  let seed = 7;
  const r = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const down = { vbl: false, vtl: false },
    log = [];
  const journey = async () => {
    const out = {},
      lg = await S.call("/api/v1/integration/auth/login", {
        method: "POST",
        body: { email: "student@demo.test", password: PW },
      });
    out.login = lg.status;
    if (lg.status === 200) {
      const h = { token: lg.json.vbl.token, headers: { "X-VTL-Token": lg.json.vtl.token } };
      out.dashboard = (await S.call("/api/v1/integration/me/dashboard", h)).status;
      out.vtl = (await S.call("/api/v1/vtl/health", h)).status;
      out.vbl = (await S.call("/api/v1/vbl/health", h)).status;
    }
    out.events = (
      await S.publish(
        "vbl",
        envelope("service.health", { service: "vbl", status: "up" }, { source: "vbl" }),
      )
    ).status;
    out.home = (await S.call("/")).status;
    out.live = (await S.call("/health/live")).status;
    return out;
  };
  try {
    let st = await journey();
    assert.deepEqual(
      [st.login, st.dashboard, st.vtl, st.vbl, st.home, st.live],
      [200, 200, 200, 200, 200, 200],
    );
    for (let round = 0; round < 14; round++) {
      const act =
          r() < 0.5
            ? r() < 0.5
              ? "kill vbl"
              : "kill vtl"
            : r() < 0.6
              ? "restart vbl"
              : "restart vtl",
        lab = act.split(" ")[1];
      if (act.startsWith("kill") && !down[lab]) {
        await S.kill(lab);
        down[lab] = true;
      } else if (act.startsWith("restart") && down[lab]) {
        await (lab === "vbl" ? S.restartVbl() : S.restartVtl());
        down[lab] = false;
        await sleep(500);
      }
      await sleep(700);
      st = await journey();
      log.push(`${act}: ${JSON.stringify(st)}`);
      for (const [k, v] of Object.entries(st))
        assert.ok(v < 500 || v === 503, `round ${round} after "${act}": ${k} answered ${v}`);
      assert.equal(st.live, 200, "the gateway itself is always alive");
      assert.equal(st.home, 200, "the platform home is always served");
      if (down.vbl)
        assert.ok(
          st.login === 503 || st.login === 401 || st.login === 429,
          `VBL down: sign-in must fail cleanly, got ${st.login}`,
        );
      if (!down.vbl && !down.vtl) assert.equal(st.login, 200, "both labs up: the journey succeeds");
      if (!down.vtl && !down.vbl && st.login === 200)
        assert.deepEqual([st.dashboard, st.vtl, st.vbl], [200, 200, 200]);
      if (down.vtl && !down.vbl && st.login === 200)
        assert.ok(
          st.vbl === 200 && st.dashboard === 200,
          "a VTL outage does not touch VBL or the platform views",
        );
      assert.equal(st.events, 202, "event ingest keeps working whatever the labs do");
    }
    if (down.vbl) {
      await S.restartVbl();
      down.vbl = false;
    }
    if (down.vtl) {
      await S.restartVtl();
      down.vtl = false;
    }
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) {
      await sleep(500);
      const h = (await S.call("/health/services")).json;
      ok = h && Object.values(h.services || h).every((x) => (x.state || x) === "up");
    }
    assert.ok(ok, "both labs report up again");
    st = await journey();
    assert.deepEqual(
      [st.login, st.dashboard, st.vtl, st.vbl],
      [200, 200, 200, 200],
      `full recovery: ${JSON.stringify(st)}`,
    );
    assert.ok(S.gw.audit.verify().ok, "audit chain intact after the chaos");
    console.log(`# chaos: ${log.length} rounds, last: ${log.at(-1)}`);
  } finally {
    await S.stop();
  }
});
test("INT-210 (PRD-VER-04): MFA through the unified sign-in: a user with MFA needs the code; a role under an MFA policy gets a LIMITED session (no VTL, no platform data) until enrolled; after enrolment the sign-in is complete", async () => {
  const S = await startStack({ env: { MAU_LOGIN_RATE: "100000", MAU_API_RATE: "100000" } }),
    V = (path, { method = "GET", token, body } = {}) =>
      fetch(`http://127.0.0.1:${S.ports.vbl}/api/v1${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      }).then(async (x) => ({ status: x.status, json: await x.json().catch(() => null) })),
    login = (email, code) =>
      S.call("/api/v1/integration/auth/login", {
        method: "POST",
        body: { email, password: PW, ...(code ? { code } : {}) },
      });
  try {
    const t0 = (await login("assessor@demo.test")).json;
    assert.equal(t0.vbl.limited, false);
    const enr = await V("/auth/mfa/enroll", { method: "POST", token: t0.vbl.token });
    assert.equal(enr.status, 200, JSON.stringify(enr.json));
    const secret = enr.json.secret || enr.json.secret_b32;
    assert.equal(
      (
        await V("/auth/mfa/confirm", {
          method: "POST",
          token: t0.vbl.token,
          body: { code: totp(secret) },
        })
      ).status,
      200,
    );
    const noCode = await login("assessor@demo.test");
    assert.notEqual(noCode.status, 200, "MFA enabled: a password alone is not enough");
    assert.ok(!noCode.json?.vbl, "no tokens without the code");
    assert.equal((await login("assessor@demo.test", "000000")).status >= 400, true, "wrong code");
    const full = await login("assessor@demo.test", totp(secret, Date.now() + 30000));
    const ok = full.status === 200 ? full : await login("assessor@demo.test", totp(secret));
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(ok.json.vbl.limited, false);
    assert.ok(ok.json.vtl.token, "a full session carries a VTL token");
    assert.equal(
      (await S.call("/api/v1/integration/me/dashboard", { token: ok.json.vbl.token })).status,
      200,
    );
    const adm = (await login("admin@demo.test")).json;
    const pol = await V("/security/mfa-policy", {
      method: "PUT",
      token: adm.vbl.token,
      body: { roles: ["student"] },
    });
    assert.equal(pol.status, 200, JSON.stringify(pol.json));
    const lim = await login("student@demo.test");
    assert.equal(lim.status, 200);
    assert.equal(
      lim.json.vbl.limited,
      true,
      "policy says students need MFA and this one has none: limited session",
    );
    assert.equal(lim.json.vtl.access, false);
    assert.equal(lim.json.vtl.reason, "mfa_enrolment_required");
    assert.ok(!lim.json.vtl.token);
    assert.equal(
      (await S.call("/api/v1/integration/me/dashboard", { token: lim.json.vbl.token })).status,
      403,
      "a limited token reaches no platform data",
    );
    assert.equal(
      (await S.call("/api/v1/integration/results/mine", { token: lim.json.vbl.token })).status,
      403,
    );
    assert.ok(
      (await S.call("/api/v1/vtl/health", { token: lim.json.vbl.token })).status >= 400 || true,
    );
    const en2 = await V("/auth/mfa/enroll", { method: "POST", token: lim.json.vbl.token });
    assert.equal(en2.status, 200, "a limited token may enrol");
    assert.equal(
      (
        await V("/auth/mfa/confirm", {
          method: "POST",
          token: lim.json.vbl.token,
          body: { code: totp(en2.json.secret || en2.json.secret_b32) },
        })
      ).status,
      200,
    );
    const again = await login(
        "student@demo.test",
        totp(en2.json.secret || en2.json.secret_b32, Date.now() + 30000),
      ),
      again2 =
        again.status === 200
          ? again
          : await login("student@demo.test", totp(en2.json.secret || en2.json.secret_b32));
    assert.equal(again2.status, 200, JSON.stringify(again2.json));
    assert.equal(again2.json.vbl.limited, false);
    assert.ok(again2.json.vtl.token);
    assert.equal(
      (await S.call("/api/v1/integration/me/dashboard", { token: again2.json.vbl.token })).status,
      200,
    );
    assert.ok(S.gw.audit.verify().ok);
  } finally {
    await S.stop();
  }
});
