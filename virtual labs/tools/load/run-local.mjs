#!/usr/bin/env node
// INT-181: runs the four load scenarios (login storm, event ingest, mixed lab traffic, websocket collaboration) against a freshly started
// real stack (real VBL, real VTL, the gateway) and judges them against tools/load/budgets.json. Writes tests/results/load-report.json.
//   node tools/load/run-local.mjs [--signins N] [--seconds S]
// What a run on THIS machine proves is "the budgets hold here at this scale"; it says nothing about another host or a 300-user lecture hall.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startStack, PW, envelope } from "../../tests/helpers/stack.mjs";
import { signBody } from "../../shared/utilities/sig.mjs";
import { run, judge } from "./load.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", ".."),
  B = JSON.parse(readFileSync(join(ROOT, "tools/load/budgets.json"), "utf8")),
  a = process.argv.slice(2),
  val = (f, d) => {
    const i = a.indexOf(f);
    return i >= 0 ? +a[i + 1] : d;
  };
export async function scenarios({
  signins = B.scale.run_here,
  seconds = 6,
  vblEnv = {},
  only = "",
} = {}) {
  const t0 = Date.now(),
    say = (m) => process.stderr.write(`[load ${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}\n`);
  const S = await startStack({
      vblEnv,
      env: { MAU_LOGIN_RATE: "100000", MAU_API_RATE: "100000", MAU_INGEST_RATE: "100000" },
    }),
    out = [];
  try {
    const login = (email) =>
      S.call("/api/v1/integration/auth/login", { method: "POST", body: { email, password: PW } });
    // distinct accounts (VBL throttles repeated sign-ins of ONE account, as it should): created through VBL's own admin API
    const adm = (
        await fetch(`http://127.0.0.1:${S.ports.vbl}/api/v1/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: "admin@demo.test", password: PW }),
        }).then((r) => r.json())
      ).token,
      emails = Array.from({ length: signins }, (_, i) => `load${i}@demo.test`);
    say("stack up; provisioning accounts");
    await run({
      name: "provision",
      concurrency: 8,
      requests: signins,
      durationMs: 120000,
      task: async (n) =>
        (
          await fetch(`http://127.0.0.1:${S.ports.vbl}/api/v1/users`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${adm}` },
            body: JSON.stringify({
              email: emails[n],
              name: `Load ${n}`,
              password: PW,
              role: "student",
            }),
          })
        ).status,
    });
    say("login storm");
    out.push(
      await run({
        name: "login_storm",
        concurrency: signins,
        requests: signins,
        durationMs: 120000,
        task: async (n) => (await login(emails[n])).status,
      }),
    );
    say("login storm done");
    if (only === "login") return out;
    const u = (await login("student@demo.test")).json,
      root = (await S.login("root@demo.test")).json;
    S.gw.store.run(
      "INSERT OR IGNORE INTO identities(unified_id,institution_code,role,vbl_user_id,account_status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
      "mp_load",
      "DEMO",
      "student",
      "v-load",
      "active",
      new Date().toISOString(),
      new Date().toISOString(),
    );
    out.push(
      await run({
        name: "event_ingest",
        concurrency: 20,
        durationMs: seconds * 1000,
        task: async (n) => {
          const e = envelope(
              "notification.created",
              { dedupe_key: `load-${n}-${Date.now()}`, unified_id: "mp_load", title: "load" },
              { inst: "DEMO" },
            ),
            body = JSON.stringify(e),
            s = signBody(S.sec.vbl, body);
          const r = await fetch(`${S.base}/api/v1/integration/events`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Mau-Source": "vbl",
              "X-Mau-Timestamp": s.timestamp,
              "X-Mau-Signature": s.signature,
            },
            body,
            signal: AbortSignal.timeout(15000),
          });
          await r.arrayBuffer();
          return r.status;
        },
      }),
    );
    say("event ingest done");
    const paths = [
      "/api/v1/integration/me",
      "/api/v1/integration/me/dashboard",
      "/api/v1/integration/results/mine",
      "/api/v1/integration/practice/environments",
      "/api/v1/vbl/health",
      "/api/v1/vtl/health",
    ];
    out.push(
      await run({
        name: "mixed_traffic",
        concurrency: 30,
        durationMs: seconds * 1000,
        task: async (n) => {
          const p = paths[n % paths.length],
            r = await fetch(S.base + p, {
              headers: { Authorization: `Bearer ${u.vbl.token}`, "X-VTL-Token": u.vtl.token },
              signal: AbortSignal.timeout(15000),
            });
          await r.arrayBuffer();
          return r.status;
        },
      }),
    );
    say("mixed done");
    const ws = Math.min(signins, 60);
    out.push(
      await run({
        name: "websocket_collab",
        concurrency: ws,
        requests: ws * 2,
        durationMs: 30000,
        task: (n) =>
          new Promise((ok, no) => {
            const w = new WebSocket(
                `ws://127.0.0.1:${S.ports.gw}/vtl/ws/collab?doc=load${n % 5}&create=1&token=${encodeURIComponent(u.vtl.token)}`,
              ),
              t = setTimeout(() => {
                try {
                  w.close();
                } catch {
                  /* closed */
                }
                no(new Error("no hello"));
              }, 8000);
            w.onmessage = (e) => {
              clearTimeout(t);
              w.close();
              ok(JSON.parse(e.data).type === "hello");
            };
            w.onerror = () => {
              clearTimeout(t);
              no(new Error("ws error"));
            };
          }),
      }),
    );
  } finally {
    await S.stop();
  }
  return out;
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const N = val("--signins", B.scale.run_here),
    res = await scenarios({
      signins: N,
      seconds: val("--seconds", 6),
      vblEnv: { VBL_LOGIN_IP_RATE: String(N * 10) },
    });
  let bad = 0; // VBL allows 20 sign-ins per minute per address by default; a lecture hall behind one NAT address needs it raised (VBL_LOGIN_IP_RATE)
  const dflt = (await scenarios({ signins: N, only: "login" }))[0];
  dflt.name = "login_storm_vbl_default_limit";
  res.push(dflt);
  for (const r of res) {
    if (!B[r.name]) {
      console.log(
        `INFO ${r.name.padEnd(17)} c=${String(r.concurrency).padStart(3)} ${r.requests} req, error rate ${r.error_rate} ${JSON.stringify(r.errors)}  (VBL's own default of 20 sign-ins/minute/address: raise VBL_LOGIN_IP_RATE for a campus behind one NAT address)`,
      );
      continue;
    }
    const f = judge(r, B[r.name]);
    if (f.length) bad++;
    console.log(
      `${f.length ? "FAIL" : "PASS"} ${r.name.padEnd(17)} c=${String(r.concurrency).padStart(3)} ${String(r.requests).padStart(5)} req  ${String(r.rps).padStart(7)}/s  p50 ${r.p50_ms} p95 ${r.p95_ms} p99 ${r.p99_ms} ms  errors ${r.error_rate}${f.length ? "  <- " + f.join("; ") : ""}`,
    );
  }
  mkdirSync(join(ROOT, "tests/results"), { recursive: true });
  writeFileSync(
    join(ROOT, "tests/results/load-report.json"),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        host: process.platform,
        node: process.version,
        note: "measured on the build machine; not a statement about any other host",
        results: res,
      },
      null,
      2,
    ),
  );
  process.exit(bad ? 1 : 0);
}
