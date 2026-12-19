import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { signRequest, verifyRequest, PORTAL_SECRET } from "../../core/portal.mjs";
export default svc({
  id: "AUT-104",
  lab: "AUTLAB",
  title: "Outbox dispatcher: signed push of pending results to the portal",
  summary:
    "Takes PENDING result messages from the handoff outbox (EVL-015), builds HMAC-signed requests for the portal webhook, and either POSTs them (when a portal URL is configured) or prepares and self-verifies them in dry-run; failed pushes stay pending and are retried next run.",
  actor: "admin",
  stateful: true,
  fields: [
    f("portalUrl", "text", "", "empty = dry run (prepare + verify signatures only)"),
    f("path", "text", "/api/portal/vtl/results"),
    f("timeoutMs", "number", 5000),
    f("maxPerRun", "number", 50),
  ],
  auto: { every: "2m", input: {} },
  run: async (i, ctx) => {
    need(i.path.startsWith("/"), "path must start with /");
    const S = ctx.shared,
      pend = S.keys("outbox:msg:")
        .map((k) => S.get(k))
        .filter((m) => m.status === "PENDING")
        .slice(0, i.maxPerRun);
    let sent = 0,
      failed = 0;
    const out = [];
    for (const m of pend) {
      const body = JSON.stringify({ messageId: m.id, payload: m.payload, signature: m.signature }),
        ts = String(Math.floor(Date.now() / 1000)),
        sig = signRequest(PORTAL_SECRET(), ts, "POST", i.path, body),
        selfCheck = verifyRequest({
          secret: PORTAL_SECRET(),
          ts,
          sig,
          method: "POST",
          path: i.path,
          body,
        }).ok;
      if (!selfCheck) {
        failed++;
        out.push({ id: m.id, status: "SIGNATURE SELF-CHECK FAILED" });
        continue;
      }
      if (!i.portalUrl) {
        out.push({ id: m.id, status: "DRY-RUN: ready to send", signaturePrefix: sig.slice(0, 12) });
        continue;
      }
      try {
        const r = await fetch(i.portalUrl.replace(/\/$/, "") + i.path, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "X-VTL-Timestamp": ts,
            "X-VTL-Signature": sig,
            "Idempotency-Key": m.id,
          },
          body,
          signal: AbortSignal.timeout(i.timeoutMs),
        });
        if (!r.ok) throw new Error(`portal answered ${r.status}`);
        m.status = "SENT";
        m.sentAt = ctx.now().toISOString();
        S.put(`outbox:msg:${m.id}`, m);
        ctx.audit("handoff.create", m.id, { pushed: true });
        sent++;
        out.push({ id: m.id, status: "SENT" });
      } catch (e) {
        m.attempts = (m.attempts || 0) + 1;
        m.lastError = e.message;
        S.put(`outbox:msg:${m.id}`, m);
        failed++;
        out.push({ id: m.id, status: "RETRY", error: e.message });
      }
    }
    return {
      mode: i.portalUrl ? "LIVE" : "DRY-RUN",
      pending: pend.length,
      sent,
      failed,
      messages: out,
      note: "Delivery is at-least-once with an Idempotency-Key = message id: the portal must de-duplicate.",
    };
  },
});
