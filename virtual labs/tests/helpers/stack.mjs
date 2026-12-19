// Test harness: starts REAL VBL (Python demo server), REAL VTL (Node) as child processes on free ports and an
// in-process gateway wired to both. Nothing is mocked: every test below talks to the actual subsystems.
import { spawn } from "node:child_process";
import net from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { createGateway } from "../../integration/gateway/gateway.mjs";
import { signBody } from "../../shared/utilities/sig.mjs";
export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PW = "Str0ngPassw0rd";
const free = () =>
  new Promise((ok) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = s.address().port;
      s.close(() => ok(p));
    });
  });
const rnd = () => randomBytes(24).toString("hex");
async function until(url, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (r.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`timeout waiting for ${url}`);
}

export async function startStack(opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), "mau-")),
    ports = { vbl: await free(), vtl: await free(), gw: await free() };
  const sec = { jwt: rnd(), portal: rnd(), vbl: rnd(), vtl: rnd(), por: rnd(), hook: rnd() };
  const kids = {};
  const startVbl = () => {
    kids.vbl = spawn("python3", ["tools/demo_server.py", "--port", String(ports.vbl)], {
      cwd: join(ROOT, "vbl", "backend"),
      env: {
        ...process.env,
        PYTHONDONTWRITEBYTECODE: "1",
        VBL_TRUST_PROXY: "1",
        VBL_SECRET: rnd(),
        VBL_WEBHOOK_ALLOW_PRIVATE: "1",
        VBL_WEBHOOK_ALLOW_HTTP: "1",
        ...(opts.vblEnv || {}),
      },
      stdio: "ignore",
    });
    return until(`http://127.0.0.1:${ports.vbl}/api/v1/health`);
  };
  const startVtl = () => {
    kids.vtl = spawn(process.execPath, ["core/server.mjs"], {
      cwd: join(ROOT, "vtl"),
      env: {
        ...process.env,
        PORT: String(ports.vtl),
        VTL_BASE_PATH: "/vtl",
        VTL_SECRET: rnd(),
        VTL_DATA: join(dir, "vtl"),
        VTL_PORTAL_JWT_SECRET: sec.jwt,
        VTL_PORTAL_SECRET: sec.portal,
        VTL_PORTAL_ISSUER: "mau-gateway",
        VTL_PORTAL_AUDIENCE: "virtual-technology-lab",
        VTL_AUTOPILOT: "off",
      },
      stdio: "ignore",
    });
    return until(`http://127.0.0.1:${ports.vtl}/vtl/api/v1/health`);
  };
  await Promise.all([startVbl(), startVtl()]);
  const env = {
    MAU_LOG_QUIET: "1",
    MAU_GATEWAY_PORT: String(ports.gw),
    MAU_VBL_PORT: String(ports.vbl),
    MAU_VTL_PORT: String(ports.vtl),
    MAU_INTEGRATION_DB: join(dir, "integration.db"),
    MAU_VTL_PORTAL_JWT_SECRET: sec.jwt,
    MAU_VTL_PORTAL_SECRET: sec.portal,
    MAU_EVENT_SECRET_VBL: sec.vbl,
    MAU_EVENT_SECRET_VTL: sec.vtl,
    MAU_EVENT_SECRET_PORTAL: sec.por,
    MAU_VBL_WEBHOOK_SECRET: sec.hook,
    MAU_POLL_VTL: "0",
    MAU_HEALTH_INTERVAL_MS: "600",
    MAU_HEALTH_TIMEOUT_MS: "800",
    MAU_EVENT_BASE_DELAY_MS: "1",
    MAU_EVENT_MAX_ATTEMPTS: "3",
    MAU_LOGIN_RATE: "1000",
    ...(opts.env || {}),
  };
  const gw = createGateway({ env, clock: opts.clock });
  await gw.start();
  const base = `http://127.0.0.1:${ports.gw}`,
    API = `${base}/api/v1/integration`;
  const call = async (path, { method = "GET", token, body, headers = {}, raw } = {}) => {
    const r = await fetch(path.startsWith("http") ? path : base + path, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
      redirect: "manual",
    });
    const t = await r.text();
    let j = null;
    try {
      j = JSON.parse(t);
    } catch {
      /* html */
    }
    return { status: r.status, json: j, text: t, headers: r.headers };
  };
  const login = (email, password = PW, extra = {}) =>
    call("/api/v1/integration/auth/login", { method: "POST", body: { email, password, ...extra } });
  const signed = (
    source,
    env2,
    secret = { vbl: sec.vbl, vtl: sec.vtl, portal: sec.por }[source],
    ts,
  ) => {
    const body = JSON.stringify(env2),
      s = signBody(secret, body, ts);
    return {
      source,
      body,
      headers: {
        "X-Mau-Source": source,
        "X-Mau-Timestamp": s.timestamp,
        "X-Mau-Signature": s.signature,
        "Content-Type": "application/json",
      },
    };
  };
  const publish = (source, env2, o = {}) => {
    const s = signed(source, env2, o.secret, o.ts);
    return call("/api/v1/integration/events", { method: "POST", headers: s.headers, raw: s.body });
  };
  const stop = async () => {
    await gw.stop().catch(() => {});
    for (const k of Object.values(kids)) {
      try {
        k.kill("SIGKILL");
      } catch {
        /* gone */
      }
    }
    rmSync(dir, { recursive: true, force: true });
  };
  const kill = async (n) => {
    kids[n].kill("SIGKILL");
    await new Promise((r) => kids[n].once("exit", r));
  };
  return {
    gw,
    ports,
    base,
    API,
    call,
    login,
    publish,
    signed,
    sec,
    dir,
    stop,
    kill,
    restartVbl: startVbl,
    restartVtl: startVtl,
    kids,
  };
}
let evn = 0;
export const evId = (p = "ev") => `${p}-${Date.now()}-${++evn}-${randomBytes(3).toString("hex")}`;
export const envelope = (type, data, o = {}) => ({
  event_id: o.id || evId(),
  type,
  version: "v1",
  source: o.source || "vbl",
  occurred_at: new Date().toISOString(),
  institution_code: o.inst || "DEMO",
  data,
});
