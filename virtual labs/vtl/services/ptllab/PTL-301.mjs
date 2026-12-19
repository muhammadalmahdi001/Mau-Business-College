import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { svc, f } from "../../core/define.mjs";
import { need, forbid } from "../../core/util.mjs";
import { Store } from "../../core/store.mjs";
import { emit } from "../../core/events.mjs";
import { verifyRequest } from "../../core/portal.mjs";
import {
  pushEvents,
  handshake,
  freshState,
  lag,
  replayDead,
  COOLDOWN_MS,
} from "../../core/lib/portalclient.mjs";
// Stand-in portal used for the default run: verifies our signature exactly as a real portal must, fails on demand.
async function fakePortal(secret, plan) {
  const seen = new Set(),
    got = [];
  let n = 0;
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
        path: q.url.split("?")[0],
        body: b,
      });
      if (!v.ok) {
        s.statusCode = 401;
        return s.end(JSON.stringify({ error: v.reason }));
      }
      if (q.url === "/vtl/health") {
        s.setHeader("content-type", "application/json");
        return s.end(
          JSON.stringify({ ok: true, version: "portal-sim-1.0", time: new Date().toISOString() }),
        );
      }
      const act = plan[n++] || "ok";
      if (act === "503") {
        s.statusCode = 503;
        return s.end("maintenance");
      }
      const j = JSON.parse(b),
        idem = q.headers["idempotency-key"];
      if (idem !== j.batchId) {
        s.statusCode = 400;
        return s.end("idempotency key must equal batchId");
      }
      if (seen.has(j.batchId)) {
        s.statusCode = 409;
        return s.end("duplicate");
      }
      seen.add(j.batchId);
      got.push(...j.events.map((e) => e.seq));
      s.setHeader("content-type", "application/json");
      s.end(JSON.stringify({ accepted: j.count }));
    });
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  return {
    url: `http://127.0.0.1:${srv.address().port}`,
    got,
    close: () =>
      new Promise((ok) => {
        srv.close(ok);
        srv.closeAllConnections?.();
      }),
  };
}
export default svc({
  id: "PTL-301",
  lab: "PTLLAB",
  title:
    "Production connector to the school portal: signed event push with retry, circuit breaker and dead-lettering",
  summary:
    "The outbound half of the portal integration (the portal already pulls from VTL; this pushes). It sends the published VTL events (submissions, assessment decisions, certificates, at-risk flags, reminders...) to the portal's HTTPS endpoint in ordered, idempotent batches signed with the same HMAC scheme and replay window the inbound routes use. It keeps a delivery cursor so nothing is lost or duplicated, retries on network errors/5xx/429, opens a circuit breaker after 5 consecutive failures and probes with one trial batch after 5 minutes, stops on authentication errors instead of hammering, dead-letters batches the portal permanently refuses (4xx) and can replay them. A handshake checks reachability, the shared secret and clock skew before go-live. Without a portal URL it runs a full rehearsal against a stand-in portal that verifies signatures.",
  actor: "admin",
  stateful: true,
  auto: { every: "1m", input: {} },
  untested:
    "the real school portal's endpoints, authentication details and payload expectations are unknown: the connector is exercised against a stand-in portal that checks our signatures, idempotency keys and failure modes, not against the production portal; paths, field names and secrets must be agreed with the portal team and confirmed in a staging handshake.",
  fields: [
    f("action", "text", "push", "push | handshake | status | replay | reset", [
      "push",
      "handshake",
      "status",
      "replay",
      "reset",
    ]),
    f(
      "baseUrl",
      "text",
      "",
      "portal base URL (empty = rehearsal against a stand-in portal; or VTL_PORTAL_PUSH_URL)",
    ),
    f("eventsPath", "text", "/vtl/events"),
    f("healthPath", "text", "/vtl/health"),
    f("batchSize", "number", 50),
    f("maxBatches", "number", 5),
    f("allowPrivate", "text", "no", "portal is on a private network", ["no", "yes"]),
    f("allowInsecureLocal", "text", "no", "tests only", ["no", "yes"]),
  ],
  async run(i, ctx) {
    forbid(["admin", "trainer"].includes(ctx.user.role) || ctx.user.id === "system", "Admin only");
    need(
      i.batchSize >= 1 && i.batchSize <= 500 && i.maxBatches >= 1 && i.maxBatches <= 50,
      "batchSize 1-500, maxBatches 1-50",
    );
    const state = ctx.sys.get("portal-push") || freshState(),
      baseUrl = i.baseUrl || process.env.VTL_PORTAL_PUSH_URL || "",
      opts = {
        allowPrivate: i.allowPrivate === "yes",
        allowInsecureLocal: i.allowInsecureLocal === "yes",
      },
      nowMs = ctx.now().getTime();
    if (i.action === "reset") {
      ctx.sys.put("portal-push", freshState());
      return { reset: true };
    }
    if (i.action === "status")
      return {
        configured: !!baseUrl,
        ...lag(ctx.store, state),
        delivered: state.delivered,
        circuit: state.circuit,
        consecutiveFailures: state.consecutiveFailures,
        lastError: state.lastError,
        lastSuccessAt: state.lastSuccessAt,
        deadLetters: state.deadLetters,
      };
    if (i.action === "replay") {
      const n = replayDead(state);
      ctx.sys.put("portal-push", state);
      ctx.audit("portal.replay", "PTL-301", { batches: n });
      return { replayed: n, cursor: state.cursor };
    }
    if (i.action === "handshake") {
      need(baseUrl, "baseUrl required");
      return handshake({ baseUrl, healthPath: i.healthPath, now: nowMs, ...opts });
    }
    if (baseUrl) {
      const r = await pushEvents({
        store: ctx.store,
        state,
        baseUrl,
        eventsPath: i.eventsPath,
        batchSize: i.batchSize,
        maxBatches: i.maxBatches,
        now: nowMs,
        ...opts,
      });
      ctx.sys.put("portal-push", state);
      if (r.sent) ctx.audit("portal.push", "PTL-301", { sent: r.sent });
      return {
        target: new URL(baseUrl).host,
        ...r,
        ...lag(ctx.store, state),
        circuit: state.circuit.state,
        deadLetters: state.deadLetters.length,
      };
    }
    // rehearsal on a scratch store against the stand-in portal
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-portal-")),
      store = new Store(dir),
      secret = "rehearsal-secret",
      portal = await fakePortal(secret, ["ok", "503", "503", "ok"]),
      st = freshState(),
      t0 = Date.now(),
      act = [];
    try {
      for (let k = 1; k <= 7; k++)
        emit(
          store,
          ["submission.create", "assessment.decision", "certificate.issued", "atrisk.flagged"][
            k % 4
          ],
          { n: k },
          "rehearsal",
          new Date(t0 + k),
        );
      emit(store, "internal.debug", {}, "rehearsal");
      const o = {
        store,
        state: st,
        baseUrl: portal.url,
        secret,
        allowInsecureLocal: true,
        batchSize: 3,
        maxBatches: 10,
      };
      const hs = await handshake({
        baseUrl: portal.url,
        secret,
        allowInsecureLocal: true,
        now: t0,
      });
      const bad = await handshake({
        baseUrl: portal.url,
        secret: "wrong",
        allowInsecureLocal: true,
        now: t0,
      });
      const r1 = await pushEvents({ ...o, now: t0 });
      act.push({ step: "first run (portal in maintenance for batch 2)", ...r1, cursor: st.cursor });
      const r2 = await pushEvents({ ...o, now: t0 + 1000 });
      act.push({
        step: "retry (still down)",
        sent: r2.sent,
        log: r2.log,
        failures: st.consecutiveFailures,
      });
      const r3 = await pushEvents({ ...o, now: t0 + 2000 });
      act.push({ step: "portal recovered", sent: r3.sent, log: r3.log, cursor: st.cursor });
      const ordered = portal.got.every((s, k, a) => !k || s > a[k - 1]);
      return {
        rehearsal: true,
        handshake: hs,
        handshakeWithWrongSecret: bad,
        steps: act,
        portalReceivedSeqs: portal.got,
        inOrderNoDuplicates: ordered && new Set(portal.got).size === portal.got.length,
        eventsPublished: 7,
        delivered: st.delivered,
        note: "Set baseUrl (or VTL_PORTAL_PUSH_URL) and the shared VTL_PORTAL_SECRET to push to the real portal; the scheduled job then delivers new events every minute.",
        circuitRules: `opens after 5 consecutive failures, trial batch after ${COOLDOWN_MS / 60000} minutes`,
      };
    } finally {
      await portal.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
});
