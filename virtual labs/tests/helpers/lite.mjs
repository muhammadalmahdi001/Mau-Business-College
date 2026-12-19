// A gateway with NO lab processes behind it: fast, and enough for everything that only needs the integration store
// (signed ingest, rate limits, size classes, reload, headers, metrics). Identities are inserted straight into the store.
import net from "node:net";
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createGateway } from "../../integration/gateway/gateway.mjs";
import { signBody } from "../../shared/utilities/sig.mjs";
export { envelope, evId } from "./stack.mjs";
const rnd = () => randomBytes(24).toString("hex"),
  free = () =>
    new Promise((ok) => {
      const s = net.createServer();
      s.listen(0, "127.0.0.1", () => {
        const p = s.address().port;
        s.close(() => ok(p));
      });
    });
export async function startLite(opts = {}) {
  const dir = mkdtempSync(join(tmpdir(), "mau-lite-")),
    port = await free(),
    sec = { jwt: rnd(), portal: rnd(), vbl: rnd(), vtl: rnd(), por: rnd(), hook: rnd() };
  const env = {
    MAU_LOG_QUIET: "1",
    MAU_GATEWAY_PORT: String(port),
    MAU_VBL_PORT: String(await free()),
    MAU_VTL_PORT: String(await free()),
    MAU_INTEGRATION_DB: join(dir, "integration.db"),
    MAU_VTL_PORTAL_JWT_SECRET: sec.jwt,
    MAU_VTL_PORTAL_SECRET: sec.portal,
    MAU_EVENT_SECRET_VBL: sec.vbl,
    MAU_EVENT_SECRET_VTL: sec.vtl,
    MAU_EVENT_SECRET_PORTAL: sec.por,
    MAU_VBL_WEBHOOK_SECRET: sec.hook,
    MAU_POLL_VTL: "0",
    MAU_HEALTH_INTERVAL_MS: "60000",
    MAU_EVENT_BASE_DELAY_MS: "1",
    MAU_LOGIN_RATE: "1000",
    ...(opts.env || {}),
  };
  const gw = createGateway({ env, clock: opts.clock });
  await gw.start();
  const base = `http://127.0.0.1:${port}`;
  /** @param {string} path @param {{method?: string, token?: string, body?: any, headers?: Record<string,string>, raw?: string}} [o] */
  const call = async (path, { method = "GET", token, body, headers = {}, raw } = {}) => {
    const r = await fetch(base + path, {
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
      /* not json */
    }
    return { status: r.status, json: j, text: t, headers: r.headers };
  };
  const signed = (
    source,
    e,
    secret = { vbl: sec.vbl, vtl: sec.vtl, portal: sec.por }[source],
    ts,
  ) => {
    const body = JSON.stringify(e),
      s = signBody(secret, body, ts);
    return {
      body,
      headers: {
        "X-Mau-Source": source,
        "X-Mau-Timestamp": s.timestamp,
        "X-Mau-Signature": s.signature,
        "Content-Type": "application/json",
      },
    };
  };
  const publish = (source, e, o = {}) => {
    const s = signed(source, e, o.secret, o.ts);
    return call("/api/v1/integration/events", {
      method: "POST",
      headers: { ...s.headers, ...(o.headers || {}) },
      raw: s.body,
    });
  };
  const addIdentity = (id, inst = "DEMO", role = "student", extra = {}) => {
    const t = new Date().toISOString();
    gw.store.run(
      "INSERT INTO identities(unified_id,institution_code,role,vbl_user_id,vtl_user_id,display_name,account_status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
      id,
      inst,
      role,
      `v-${id}`,
      id,
      extra.name ?? null,
      extra.status ?? "active",
      t,
      t,
    );
    return id;
  };
  // raw HTTP with an arbitrary Host header / slow body (fetch cannot do either)
  const rawHttp = ({
    path = "/",
    method = "GET",
    headers = {},
    body,
    hostHeader,
    chunks,
    delayMs = 0,
  }) =>
    new Promise((ok, no) => {
      const rq = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: { ...(hostHeader ? { Host: hostHeader } : {}), ...headers },
          agent: false,
        },
        (r) => {
          let t = "";
          r.on("data", (c) => (t += c));
          r.on("end", () => ok({ status: r.statusCode, headers: r.headers, text: t }));
        },
      );
      rq.on("error", no);
      if (chunks) {
        (async () => {
          for (const c of chunks) {
            rq.write(c);
            await new Promise((r) => setTimeout(r, delayMs));
          }
          rq.end();
        })();
      } else rq.end(body);
    });
  const stop = async () => {
    await gw.stop().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  };
  return {
    gw,
    base,
    port,
    dir,
    sec,
    call,
    signed,
    publish,
    addIdentity,
    rawHttp,
    stop,
    API: `${base}/api/v1/integration`,
  };
}
