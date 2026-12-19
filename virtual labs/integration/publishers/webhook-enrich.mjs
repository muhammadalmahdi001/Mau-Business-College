// @ts-check
// INT-159 (PRD-FLW-03): webhook enrichment. VBL's webhooks are deliberately thin ({id, type, entity, entity_id}, no content). On a VERIFIED
// webhook that concerns assessments, evidence or competencies, the gateway uses the scoped service account (MAU_VBL_SERVICE_ACCOUNTS,
// read-only access to the institution) to fetch the full record through VBL's read API and converts it into contract events, exactly like
// the scheduled publisher but within seconds. The raw webhook is kept (kind vbl_webhook) AND the converted events are stored. Refreshes are
// coalesced per institution so a burst of webhooks causes one pass, never one pass per webhook. Off unless MAU_ENRICH_WEBHOOKS=1.
const RELEVANT = /(assess|evidence|decision|attempt|competen|submission|rubric)/i;
export class WebhookEnricher {
  /** @type {any} */ cfg;
  /** @type {any} */ publisher;
  /** @type {any} */ audit;
  /** @type {any} */ log;
  /** @type {any} */ metrics;
  constructor({ cfg, publisher, audit, log, metrics }) {
    Object.assign(this, { cfg, publisher, audit, log, metrics });
    this.running = new Map();
    this.again = new Set();
    this.stats = { webhooks: 0, relevant: 0, refreshes: 0, converted: 0, failures: 0 };
    this.pending = new Set();
  }
  get enabled() {
    return this.cfg.enrichWebhooks && this.publisher.accounts.length > 0;
  }
  relevant(ev) {
    return RELEVANT.test(String(ev?.type || "")) || RELEVANT.test(String(ev?.entity || ""));
  }
  onWebhook(ev, institutionCode) {
    this.stats.webhooks++;
    if (!this.enabled || !this.relevant(ev)) return false;
    this.stats.relevant++;
    const inst = institutionCode || "UNMAPPED";
    if (this.running.has(inst)) {
      this.again.add(inst);
      return true;
    }
    const run = async () => {
      try {
        do {
          this.again.delete(inst);
          const r = await this.publisher.refreshInstitution(inst);
          this.stats.refreshes++;
          const n = r.accounts.reduce((a, x) => a + x.results + x.evidence, 0);
          this.stats.converted += n;
          if (!r.ok) this.stats.failures++;
          this.audit.record("enrich:vbl", "webhook.enriched", inst, { converted: n, ok: r.ok });
        } while (this.again.has(inst));
      } catch (e) {
        this.stats.failures++;
        this.log.warn("webhook enrichment failed", { error: e.message });
      } finally {
        this.running.delete(inst);
        this.pending.delete(p);
      }
    };
    const p = run();
    this.running.set(inst, p);
    this.pending.add(p);
    return true;
  }
  /** Resolves when every queued refresh has finished (tests, graceful shutdown). */
  async idle() {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }
}
