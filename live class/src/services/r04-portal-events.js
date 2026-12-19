import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export default {
  id: 'portal-events',
  order: 8.2,
  codes: {
    'LC-519': ['B', 'Outbound portal events with retries, idempotency id and HMAC signature'],
    'LC-516': [
      'P',
      'Notification events forwarded to the portal adapter',
      'Delivers to configured webhook or a simulated file sink',
    ],
    'LC-525': ['B', 'Integration failures recorded'],
    'LC-526': ['B', 'Reconciliation re-sends undelivered/dead events after downtime'],
  },
  init(ctx) {
    const O = () => ctx.db.t('portal_outbox');
    const sink = path.join(ctx.cfg.dataDir, 'outbox', 'portal-events.jsonl');
    fs.mkdirSync(path.dirname(sink), { recursive: true });
    const sign = body => crypto.createHmac('sha256', ctx.integrationKey).update(body).digest('hex');
    ctx.jobs.handle('portal_event', async p => {
      const o = O().get(p.id);
      if (!o || o.status === 'delivered') return;
      const body = JSON.stringify({ id: o.id, type: o.type, at: o.createdAt, payload: o.payload });
      const ts = Date.now();
      try {
        if (process.env.LC_PORTAL_WEBHOOK) {
          const res = await fetch(process.env.LC_PORTAL_WEBHOOK, {
            method: 'POST',
            headers: {
              'content-type': 'application/json',
              'x-event-id': o.id,
              'x-signature': sign(body),
              'x-timestamp': String(ts),
              'x-signature-v2': crypto
                .createHmac('sha256', ctx.integrationKey)
                .update(ts + '.' + body)
                .digest('hex'),
            },
            body,
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) throw new Error('webhook_' + res.status);
        } else if (process.env.LC_ENV === 'production' || process.env.NODE_ENV === 'production')
          throw new Error('no_webhook_in_production');
        else fs.appendFileSync(sink, body + '\n');
        O().update(o.id, {
          status: 'delivered',
          deliveredAt: Date.now(),
          simulated: !process.env.LC_PORTAL_WEBHOOK,
        });
      } catch (e) {
        ctx.db
          .t('integration_failures')
          .insert({ eventId: o.id, type: o.type, error: String(e.message), at: Date.now() });
        O().update(o.id, { status: 'retrying', attempts: (o.attempts || 0) + 1 });
        throw e;
      }
    });
    const emit = (type, payload) => {
      const o = O().insert({ type, payload, status: 'pending', attempts: 0 });
      ctx.jobs.enqueue('portal_event', { id: o.id });
      return o;
    };
    ctx.portalEvents = { emit };
    ctx.bus.on('session.state', ({ session, to }) =>
      emit('session.state', { sessionId: session.id, classId: session.classId, status: to }),
    );
    ctx.bus.on('attendance.approved', e => emit('attendance.approved', e));
    ctx.bus.on('notification.created', e => emit('notification.created', e));
    ctx.portalHealth = () => {
      const all = O().all();
      const lastOk = all.filter(x => x.deliveredAt).sort((a, b) => b.deliveredAt - a.deliveredAt)[0];
      return {
        mode: process.env.LC_PORTAL_WEBHOOK ? 'webhook' : 'simulated_file_sink',
        pending: all.filter(x => x.status === 'pending' || x.status === 'retrying').length,
        deliveredTotal: all.filter(x => x.status === 'delivered').length,
        failures24h: ctx.db.t('integration_failures').count(f => Date.now() - f.at < 86400000),
        lastDeliveredAt: lastOk?.deliveredAt || null,
        adapter: ctx.portal.kind,
      };
    };
    ctx.route('GET', '/api/v1/admin/integration/health', { need: 'admin' }, () => ({
      ...ctx.portalHealth(),
      failures: ctx.db.t('integration_failures').all().slice(-20),
    }));
    ctx.route('POST', '/api/v1/admin/integration/reconcile', { need: 'admin' }, r => {
      let n = 0;
      for (const o of O().where(o => o.status !== 'delivered')) {
        const dead = ctx.db
          .t('jobs')
          .find(j => j.name === 'portal_event' && j.payload.id === o.id && j.status === 'dead');
        if (dead) ctx.db.t('jobs').update(dead.id, { status: 'queued', attempts: 0, runAt: Date.now() });
        else if (
          !ctx.db
            .t('jobs')
            .find(
              j =>
                j.name === 'portal_event' &&
                j.payload.id === o.id &&
                ['queued', 'running'].includes(j.status),
            )
        )
          ctx.jobs.enqueue('portal_event', { id: o.id });
        n++;
      }
      ctx.log.audit(r, 'integration.reconciled', { requeued: n });
      return { requeued: n };
    });
  },
};
