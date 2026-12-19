// B6-042: critical and warning alerts are posted to an external URL (chat tool, pager, SIEM) with an HMAC signature, retried through the job queue, and counted when they fail.
import crypto from 'node:crypto';
import { svc, act, get, kv, F, tbl, hmac } from '../../../lib/b6.js';
export default svc({
  id: 'security-alert-webhook',
  code: 'B6-042',
  group: 'security6',
  order: 661,
  who: ['admin'],
  name: 'Alert webhook: signed delivery of critical alerts to an external channel',
  closes: {
    'LC-390': ['B', 'Alerts reach an external channel with signature, retry and failure counts'],
    'LC-356': ['P', 'Webhook is an additional institution-approved channel'],
  },
  summary:
    'Set a URL and secret. Every new critical or warning alert is queued as a job that POSTs JSON with an “x-lc-signature: sha256=…” header (HMAC of the body). A non-2xx answer or timeout is retried by the job queue (5 attempts) and shown in the delivery list.',
  actions: [
    act('set', 'Set webhook', 'PUT', '/api/v1/b6/security/webhook', kv(), {
      fields: [
        F.text('url', 'Webhook URL (https://…)', { optional: false }),
        F.text('secret', 'Signing secret (16+ characters)', { optional: false }),
        F.sel('minSeverity', 'Send from severity', ['warning', 'critical'], 'critical'),
      ],
    }),
    act('test', 'Send a test alert', 'POST', '/api/v1/b6/security/webhook/test', kv()),
    get(
      'Deliveries',
      '/api/v1/b6/security/webhook/deliveries',
      tbl('rows', 'ts|When|time', 'kind|Alert', 'status|Status', 'attempts|Attempts'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('alert-webhook', { url: '', secret: '', minSeverity: 'critical' });
    const D = () => ctx.db.t('b6_webhook_deliveries');
    const rank = { info: 0, warning: 1, critical: 2 };
    const enqueue = a => {
      const c = cfg.get();
      if (!c.url || rank[a.severity] < rank[c.minSeverity]) return;
      const d = D().insert({ ts: Date.now(), kind: a.kind, status: 'queued', attempts: 0 });
      ctx.jobs.enqueue('b6.webhook', {
        deliveryId: d.id,
        body: JSON.stringify({
          id: a.id,
          kind: a.kind,
          severity: a.severity,
          text: a.text,
          sessionId: a.sessionId,
          at: a.createdAt,
        }),
      });
    };
    ctx.jobs.handle('b6.webhook', async p => {
      const c = cfg.get();
      const d = D().get(p.deliveryId);
      D().update(d.id, { attempts: d.attempts + 1 });
      const res = await fetch(c.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-lc-signature': 'sha256=' + hmac(c.secret, p.body) },
        body: p.body,
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        D().update(d.id, { status: 'failed_http_' + res.status });
        throw new Error('webhook_http_' + res.status);
      }
      D().update(d.id, { status: 'delivered' });
    });
    ctx.bus.on('smart.alert', a => {
      if (!a.duplicate) enqueue(a);
    });
    ctx.route('PUT', '/api/v1/b6/security/webhook', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        url: 'str:8..300',
        secret: 'str:16..200',
        minSeverity: 'enum:warning|critical?',
      });
      if (!/^https?:\/\//.test(b.url)) throw new ctx.HttpError(400, 'url_must_be_http_or_https');
      cfg.set(b);
      ctx.log.audit(r, 'b6.webhook.configured', { url: b.url, minSeverity: b.minSeverity });
      return { ok: true };
    });
    ctx.route('POST', '/api/v1/b6/security/webhook/test', { need: 'admin' }, r => {
      enqueue({
        id: 'test',
        kind: 'webhook.test',
        severity: 'critical',
        text: 'Test alert from MAU Business College Live Class',
        createdAt: Date.now(),
      });
      return { queued: true };
    });
    ctx.route('GET', '/api/v1/b6/security/webhook/deliveries', { need: 'admin' }, () => ({
      configured: !!cfg.get().url,
      rows: D().all().slice(-100).reverse(),
    }));
  },
});
