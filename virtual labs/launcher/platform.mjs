#!/usr/bin/env node
// MAU platform launcher (INT-009).
//   node launcher/platform.mjs start [all|vbl|vtl|gateway] [--mode demo|production]
//   node launcher/platform.mjs status      node launcher/platform.mjs stop
// Starts each runtime as its own OS process (VBL = Python, VTL = Node, gateway = Node), waits for health, supervises with
// bounded restarts per process (one crashing never stops the others), writes logs to data/logs, and shuts down gracefully.
import { planWorkers } from "./workers.mjs";
import { spawn } from "node:child_process";
import {
  mkdirSync,
  createWriteStream,
  existsSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2),
  cmd = argv[0] || "start";
const flag = (n, d) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : d;
};

function loadDotenv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#") && process.env[m[1]] === undefined)
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
loadDotenv(join(ROOT, ".env"));
const E = process.env,
  mode = flag("mode", E.MAU_MODE || "demo"),
  prod = mode === "production";
const DATA = resolve(ROOT, E.MAU_DATA_DIR || "data"),
  RUN = join(DATA, "run"),
  LOGS = join(DATA, "logs"),
  PID = join(RUN, "platform.pid");
const ports = {
  gateway: +E.MAU_GATEWAY_PORT || 8080,
  vbl: +E.MAU_VBL_PORT || 8000,
  vtl: +E.MAU_VTL_PORT || 4100,
};
const rnd = () => randomBytes(24).toString("hex");

if (cmd === "status" || cmd === "stop") {
  const pid = existsSync(PID) ? +readFileSync(PID, "utf8") : 0;
  if (cmd === "stop") {
    if (!pid) {
      console.log("platform is not running (no pid file)");
      process.exit(0);
    }
    try {
      process.kill(pid, "SIGTERM");
      console.log(`sent SIGTERM to launcher ${pid}`);
    } catch {
      console.log("launcher not running; removing stale pid file");
      rmSync(PID, { force: true });
    }
    process.exit(0);
  }
  let up = false;
  try {
    process.kill(pid, 0);
    up = !!pid;
  } catch {
    /* not running */
  }
  console.log(`launcher: ${up ? `running (pid ${pid})` : "not running"}`);
  try {
    const r = await fetch(`http://127.0.0.1:${ports.gateway}/health/services`, {
      signal: AbortSignal.timeout(3000),
    });
    const j = await r.json();
    console.log(`gateway : up   platform status: ${j.status}`);
    for (const [n, s] of Object.entries(j.services))
      console.log(
        `${n.padEnd(8)}: ${s.state}${s.latency_ms != null ? ` (${s.latency_ms} ms)` : ""}${s.error ? `  ${s.error}` : ""}`,
      );
  } catch {
    console.log("gateway : down");
  }
  process.exit(0);
}
if (cmd !== "start") {
  console.error(
    "usage: platform.mjs start [all|vbl|vtl|gateway] [--mode demo|production] | status | stop",
  );
  process.exit(2);
}

const which = argv[1] && !argv[1].startsWith("--") ? argv[1] : "all",
  want = (n) => which === "all" || which === n;
if (!["all", "vbl", "vtl", "gateway"].includes(which)) {
  console.error(`unknown target "${which}"`);
  process.exit(2);
}
mkdirSync(RUN, { recursive: true });
mkdirSync(LOGS, { recursive: true });
mkdirSync(join(DATA, "vbl"), { recursive: true });
mkdirSync(join(DATA, "vtl"), { recursive: true });
mkdirSync(join(DATA, "integration"), { recursive: true });

// secrets: production must supply them; demo generates throw-away ones so nothing real or guessable is ever shipped
const need = [
  "MAU_VTL_PORTAL_JWT_SECRET",
  "MAU_VTL_PORTAL_SECRET",
  "MAU_EVENT_SECRET_VBL",
  "MAU_EVENT_SECRET_VTL",
  "MAU_EVENT_SECRET_PORTAL",
  "MAU_VBL_WEBHOOK_SECRET",
  "MAU_VBL_SECRET",
  "MAU_VTL_SECRET",
];
if (prod) {
  const miss = need.filter((k) => !E[k] || E[k].length < 32);
  if (miss.length) {
    console.error(
      `production mode needs these set to random values of 32+ chars (see .env.example):\n  ${miss.join("\n  ")}`,
    );
    process.exit(1);
  }
  if (!E.MAU_PUBLIC_URL?.startsWith("https://")) {
    console.error("production mode needs MAU_PUBLIC_URL=https://...");
    process.exit(1);
  }
} else for (const k of need) E[k] ||= rnd();
// INT-135: portal-issued sign-in. The same secret is given to VBL (PORTAL_SSO_SECRET) and the gateway. Demo mode generates one; production
// needs it only when MAU_LOGIN_MODE is portal or both. INT-128: production warns (or refuses when MAU_REQUIRE_SECRETS_KEY=1) without MAU_SECRETS_KEY.
if (!prod) E.MAU_PORTAL_SSO_SECRET ||= rnd();
if (
  prod &&
  ["portal", "both"].includes(E.MAU_LOGIN_MODE) &&
  !(E.MAU_PORTAL_SSO_SECRET || "").match(/^.{32,}$/)
) {
  console.error("MAU_LOGIN_MODE=" + E.MAU_LOGIN_MODE + " needs MAU_PORTAL_SSO_SECRET (32+ chars)");
  process.exit(1);
}
if (prod && !(E.MAU_SECRETS_KEY || "").match(/^.{32,}$/)) {
  if (E.MAU_REQUIRE_SECRETS_KEY === "1") {
    console.error("MAU_REQUIRE_SECRETS_KEY=1 needs MAU_SECRETS_KEY (32+ chars)");
    process.exit(1);
  }
  console.warn(
    "WARNING: MAU_SECRETS_KEY is not set: subscriber and webhook secrets are stored in plaintext in the integration database.",
  );
}

const common = {
  MAU_GATEWAY_PORT: String(ports.gateway),
  MAU_VBL_PORT: String(ports.vbl),
  MAU_VTL_PORT: String(ports.vtl),
  MAU_INTEGRATION_DB: join(DATA, "integration", "integration.db"),
  MAU_ENV: prod ? "production" : "development",
};
const procs = {
  vbl: {
    cwd: join(ROOT, "vbl", "backend"),
    cmd: E.MAU_PYTHON || "python3",
    health: `http://127.0.0.1:${ports.vbl}/api/v1/health`,
    args: prod
      ? ["-m", "vbl.api.wsgi", "--host", "127.0.0.1", "--port", String(ports.vbl)]
      : ["tools/demo_server.py", "--port", String(ports.vbl)],
    env: {
      VBL_SECRET: E.MAU_VBL_SECRET,
      ...(E.MAU_PORTAL_SSO_SECRET
        ? {
            PORTAL_SSO_SECRET: E.MAU_PORTAL_SSO_SECRET,
            VBL_DEFAULT_INSTITUTION_CODE: E.VBL_DEFAULT_INSTITUTION_CODE || (prod ? "" : "DEMO"),
          }
        : {}),
      VBL_DB: E.VBL_DB || join(DATA, "vbl", "vbl.db"),
      VBL_TRUST_PROXY: "1",
      PYTHONDONTWRITEBYTECODE: E.PYTHONDONTWRITEBYTECODE || "1",
      ...(prod ? { VBL_DATA_KEY: E.VBL_DATA_KEY || "" } : {}),
    },
  },
  vtl: {
    cwd: join(ROOT, "vtl"),
    cmd: process.execPath,
    health: `http://127.0.0.1:${ports.vtl}/vtl/api/v1/health`,
    args: ["core/server.mjs"],
    env: {
      PORT: String(ports.vtl),
      VTL_BASE_PATH: "/vtl",
      VTL_SECRET: E.MAU_VTL_SECRET,
      VTL_DATA: join(DATA, "vtl"),
      VTL_PORTAL_JWT_SECRET: E.MAU_VTL_PORTAL_JWT_SECRET,
      VTL_PORTAL_SECRET: E.MAU_VTL_PORTAL_SECRET,
      VTL_PORTAL_ISSUER: E.MAU_SSO_ISSUER || "mau-gateway",
      VTL_PORTAL_AUDIENCE: E.MAU_VTL_AUDIENCE || "virtual-technology-lab",
      NODE_ENV: prod ? "production" : "development",
      ...(prod ? { VTL_DEV_PASSWORD: rnd() } : {}),
    },
  }, // production: VTL's built-in dev accounts get an unguessable password; sign-in goes through the unified gateway
  gateway: {
    cwd: ROOT,
    cmd: process.execPath,
    health: `http://127.0.0.1:${ports.gateway}/health/live`,
    args: ["integration/gateway/main.mjs"],
    env: {
      ...common,
      MAU_GATEWAY_HOST: E.MAU_GATEWAY_HOST || (prod ? "127.0.0.1" : "127.0.0.1"),
      MAU_TRUST_PROXY: prod ? "1" : "0",
    },
  },
};
// INT-180: VBL background workers come from launcher/workers.mjs (MAU_VBL_WORKERS; production default: webhooks only, as before)
const wplan = planWorkers(E, { prod, root: ROOT, data: DATA });
for (const w of wplan.start) procs[w.name] = w;
const children = {};
let shuttingDown = false;
const ts = () => new Date().toISOString().slice(11, 19);
function spawnOne(name) {
  const p = procs[name],
    log = createWriteStream(join(LOGS, `${name}.log`), { flags: "a" });
  const child = spawn(p.cmd, p.args, {
    cwd: p.cwd,
    env: { ...E, ...common, ...p.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const pipe = (s) => {
    s.on("data", (d) => {
      log.write(d);
      for (const l of String(d).split("\n"))
        if (l.trim() && E.MAU_VERBOSE === "1") console.log(`[${name}] ${l}`);
    });
  };
  pipe(child.stdout);
  pipe(child.stderr);
  const st = (children[name] = {
    child,
    restarts: children[name]?.restarts || 0,
    startedAt: Date.now(),
    exited: false,
  });
  child.on("error", (e) => {
    console.error(
      `[${ts()}] ${name}: cannot start (${e.code || e.message}). ${name === "vbl" ? "Is Python 3.10+ installed? Set MAU_PYTHON." : ""}`,
    );
    st.exited = true;
  });
  child.on("exit", (code, sig) => {
    st.exited = true;
    log.end();
    if (shuttingDown) return;
    console.error(`[${ts()}] ${name} exited (${sig || code}); other services keep running`);
    if (Date.now() - st.startedAt > 60000) st.restarts = 0;
    if (st.restarts < 5) {
      st.restarts++;
      const wait = Math.min(30000, 1000 * 2 ** st.restarts);
      console.error(`[${ts()}] restarting ${name} in ${wait / 1000}s (attempt ${st.restarts}/5)`);
      setTimeout(() => !shuttingDown && spawnOne(name), wait);
    } else console.error(`[${ts()}] ${name} failed 5 times; leaving it down`);
  });
}
async function waitHealthy(name, ms = 40000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (children[name]?.exited) return false;
    try {
      const r = await fetch(procs[name].health, { signal: AbortSignal.timeout(1500) });
      if (r.ok) return true;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}
async function shutdown(sig) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[${ts()}] ${sig}: stopping (gateway first, then VTL, then VBL)`);
  for (const n of ["gateway", "vtl", ...Object.keys(procs).filter((k) => procs[k].worker), "vbl"]) {
    const st = children[n];
    if (!st || st.exited) continue;
    st.child.kill("SIGTERM");
    await Promise.race([
      new Promise((r) => st.child.once("exit", r)),
      new Promise((r) => setTimeout(r, 6000)),
    ]);
    if (!st.exited) {
      st.child.kill("SIGKILL");
      console.error(`[${ts()}] ${n} did not stop in 6s; killed`);
    } else console.log(`[${ts()}] ${n} stopped`);
  }
  rmSync(PID, { force: true });
  process.exit(0);
}
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => shutdown(s));
writeFileSync(PID, String(process.pid));

console.log(`MAU platform (${mode} mode) — starting ${which}`);
let failed = 0;
// start order: the two subsystems first (in parallel, they are independent), the gateway once they have answered
const bring = async (names) => {
  for (const n of names) if (want(n)) spawnOne(n);
  for (const n of names) {
    if (!want(n)) continue;
    const ok = await waitHealthy(n);
    console.log(
      `  ${ok ? "OK  " : "FAIL"} ${n.padEnd(8)} ${ok ? procs[n].health : `did not become healthy; see ${join(LOGS, n + ".log")}`}`,
    );
    if (!ok) failed++;
  }
};
await bring(["vbl", "vtl"]);
if (want("vbl")) {
  for (const w of wplan.start) {
    spawnOne(w.name);
    console.log(`  OK   ${w.name} worker started`);
  }
  for (const k of wplan.skipped) console.log(`  SKIP vbl-${k.name} worker: ${k.reason}`);
}
await bring(["gateway"]);
if (failed)
  console.error(
    `${failed} service(s) failed to start. The others are still running (independent failure handling).`,
  );
if (want("gateway"))
  console.log(
    `\nOpen http://127.0.0.1:${ports.gateway}/   (VBL: /app   VTL: /vtl/   health: /health/services)`,
  );
if (!prod && want("vbl"))
  console.log(
    "Demo accounts (VBL, password Str0ngPassw0rd): student@demo.test, trainer@demo.test, assessor@demo.test, admin@demo.test, root@demo.test",
  );
console.log("Ctrl-C to stop.");
