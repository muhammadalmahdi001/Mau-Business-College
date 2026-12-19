// @ts-check
// INT-160 (PRD-FLW-06): notification bridge. VBL keeps notifications per company and per person, so the only honest way to read them is
// with the signed-in person's OWN token: the gateway already holds it at sign-in. It reads that person's companies and their
// notifications and relays each one once as notification.created (dedupe key = VBL's notification id). The token is used for this
// call only and is never stored; nothing is read for anyone who is not signed in. Off unless MAU_PULL_VBL_NOTIFICATIONS=1 (the
// explicit POST /notifications/pull always works for the caller).
import { sha256 } from "../../shared/utilities/sig.mjs";
const SEV = {
  critical: "critical",
  urgent: "critical",
  high: "critical",
  warning: "warning",
  warn: "warning",
  medium: "warning",
};
const str = (v, n) => (v == null ? "" : String(v)).slice(0, n);

export class NotificationBridge {
  /** @type {any} */ cfg;
  /** @type {any} */ s;
  /** @type {any} */ bus;
  /** @type {any} */ audit;
  /** @type {any} */ sso;
  /** @type {any} */ log;
  /** @type {any} */ metrics;
  constructor({ cfg, store, bus, audit, sso, log, metrics }) {
    Object.assign(this, { cfg, s: store, bus, audit, sso, log, metrics });
    this.last = new Map();
    this.stats = { pulls: 0, published: 0, duplicates: 0, skipped: 0, errors: 0 };
  }
  async pull(token, principal, { force = false } = {}) {
    const now = Date.now(),
      prev = this.last.get(principal.unified_id);
    if (!force && prev && now - prev < 30000)
      return { throttled: true, published: 0, duplicates: 0, skipped: 0 };
    this.last.set(principal.unified_id, now);
    if (this.last.size > 5000)
      for (const [k, v] of this.last) if (now - v > 60000) this.last.delete(k);
    this.stats.pulls++;
    const out = { throttled: false, companies: 0, published: 0, duplicates: 0, skipped: 0 },
      inst = principal.institution_code;
    const cos = await this.sso.call("vbl", "/api/v1/companies?limit=20", { token });
    if (cos.status !== 200) {
      this.stats.errors++;
      return { ...out, error: `VBL answered ${cos.status}` };
    }
    for (const c of (cos.json?.items || []).slice(0, 20)) {
      const r = await this.sso.call(
        "vbl",
        `/api/v1/companies/${encodeURIComponent(c.id)}/notifications/mine`,
        { token },
      );
      out.companies++;
      if (r.status !== 200) {
        out.skipped++;
        continue;
      }
      for (const n of (r.json?.items || []).slice(0, 100)) {
        const title = str(n.title ?? n.subject ?? n.message ?? n.kind, 200),
          nid = n.id ?? sha256(`${c.id}|${title}|${n.created_at ?? ""}`).slice(0, 24);
        if (!title) {
          out.skipped++;
          continue;
        }
        const dedupe = `vbl:${str(nid, 100)}`.replace(/[^A-Za-z0-9_.:@/-]/g, "_"),
          body = str(n.body ?? n.detail ?? (n.title ? n.message : ""), 4000);
        if (
          this.s.get(
            "SELECT 1 AS x FROM records WHERE kind='notification' AND rkey=?",
            `${principal.unified_id}:${dedupe}`,
          )
        ) {
          out.duplicates++;
          continue;
        }
        try {
          this.bus.publish(
            {
              event_id: `vbl-ntf-${sha256(`${principal.unified_id}|${dedupe}`).slice(0, 32)}`,
              type: "notification.created",
              version: "v1",
              source: "vbl",
              occurred_at:
                str(n.created_at, 40) && !Number.isNaN(Date.parse(n.created_at))
                  ? new Date(n.created_at).toISOString()
                  : new Date(now).toISOString(),
              institution_code: inst,
              data: {
                dedupe_key: dedupe,
                unified_id: principal.unified_id,
                title,
                ...(body ? { body } : {}),
                severity: SEV[String(n.severity ?? n.priority ?? "").toLowerCase()] || "info",
                link: "/app",
              },
            },
            "bridge:vbl-notifications",
          );
          out.published++;
        } catch (e) {
          out.skipped++;
          this.log.warn("notification not relayed", { error: e.message });
        }
      }
    }
    this.stats.published += out.published;
    this.stats.duplicates += out.duplicates;
    this.stats.skipped += out.skipped;
    this.metrics?.inc("mau_notification_pulls_total", { outcome: "ok" });
    return out;
  }
}
