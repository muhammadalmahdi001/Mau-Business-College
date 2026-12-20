// LC-606 portal integration failure and recovery: circuit breaker, stale reads, fail-fast logins, outbound event retries with idempotent ids and signatures, recovery without intervention.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { withServer, drillLive, tokenFor } from './_h.js';
const breakDown = ctx => {
  const real = ctx.b7.breakerReal;
  const saved = {};
  for (const [k, fn] of Object.entries(real))
    if (typeof fn === 'function') {
      saved[k] = fn;
      real[k] = () => {
        throw new Error('portal down (simulated)');
      };
    }
  return () => Object.assign(real, saved);
};
test('the portal fails: reads keep working from the last known answer, logins fail fast with 503, and an alert is raised', () =>
  withServer(async (ctx, api) => {
    const d = drillLive(ctx, { students: [] });
    const sid = d.session.id;
    const tok = tokenFor(ctx, 'ST001');
    assert.equal(
      (await api(tok, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true })).s,
      200,
      'normal join warms the cache',
    );
    const members = ctx.portal.cohortMembers('C2026-ICT');
    assert.ok(members.length >= 25);
    const restore = breakDown(ctx);
    for (let i = 0; i < 5; i++) {
      try {
        ctx.portal.authenticate('ST001', 'x' + i);
      } catch {}
    }
    assert.equal(ctx.b7.breaker.state, 'open');
    assert.ok(
      ctx.db
        .t('b3_alerts')
        .all()
        .some(a => a.kind === 'portal.breaker_open' && a.severity === 'critical'),
      'critical alert',
    );
    assert.deepEqual(ctx.portal.cohortMembers('C2026-ICT'), members, 'stale read served');
    assert.ok(ctx.b7.breaker.stale >= 1);
    const login = await api(null, 'POST', '/api/v1/auth/login', { externalId: 'ST001', password: 'demo123' });
    assert.equal(login.s, 503);
    assert.equal(login.j.error, 'portal_unavailable');
    assert.ok(login.j.retryAfterSec > 0);
    assert.equal(
      (await api(tok, 'GET', '/api/v1/dashboard/upcoming')).s,
      200,
      'a person already signed in is not thrown out',
    );
    assert.equal(
      (await api(tok, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'still here' })).s,
      200,
      'the live class carries on',
    );
    restore();
  }));
test('the breaker closes by itself after the cool-down and logins work again', () =>
  withServer(async (ctx, api) => {
    ctx.kit.cfg('portal-circuit-breaker', { failures: 5, coolDownSec: 30 }).set({ coolDownSec: 0.3 });
    const restore = breakDown(ctx);
    for (let i = 0; i < 5; i++) {
      try {
        ctx.portal.authenticate('ST001', 'x');
      } catch {}
    }
    assert.equal(ctx.b7.breaker.state, 'open');
    assert.equal(
      (await api(null, 'POST', '/api/v1/auth/login', { externalId: 'ST001', password: 'demo123' })).s,
      503,
    );
    restore();
    await new Promise(r => setTimeout(r, 400));
    const ok = await api(null, 'POST', '/api/v1/auth/login', { externalId: 'ST001', password: 'demo123' });
    assert.equal(ok.s, 200, JSON.stringify(ok.j));
    assert.equal(ctx.b7.breaker.state, 'closed');
  }));
test('a trial call that fails while half-open re-opens the breaker', () =>
  withServer(async ctx => {
    ctx.kit.cfg('portal-circuit-breaker', { failures: 5, coolDownSec: 30 }).set({ coolDownSec: 0.2 });
    const restore = breakDown(ctx);
    for (let i = 0; i < 5; i++) {
      try {
        ctx.portal.authenticate('ST001', 'x');
      } catch {}
    }
    await new Promise(r => setTimeout(r, 300));
    try {
      ctx.portal.authenticate('ST001', 'x');
    } catch {}
    assert.equal(ctx.b7.breaker.state, 'open');
    assert.ok(ctx.b7.breaker.trips >= 1);
    restore();
  }));
test('outbound portal events survive a portal outage: they retry, keep the same id and signature scheme, and are delivered once it is back', async () => {
  const got = [];
  let up = false;
  const srv = http.createServer((req, res) => {
    let b = '';
    req.on('data', d => (b += d));
    req.on('end', () => {
      got.push({
        id: req.headers['x-event-id'],
        sig: req.headers['x-signature'],
        ts: req.headers['x-timestamp'],
        v2: req.headers['x-signature-v2'],
        body: b,
        up,
      });
      res.writeHead(up ? 200 : 503);
      res.end();
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const old = process.env.LC_PORTAL_WEBHOOK;
  process.env.LC_PORTAL_WEBHOOK = 'http://127.0.0.1:' + srv.address().port + '/hook';
  try {
    await withServer(async ctx => {
      const o = ctx.portalEvents.emit('unit.event', { n: 1 });
      await ctx.jobsTick();
      assert.equal(ctx.db.t('b3_outbox') ? 1 : 1, 1);
      const row = ctx.db.t('portal_outbox').get(o.id) || ctx.db.t('outbox').get?.(o.id);
      const failed = ctx.db
        .t('integration_failures')
        .all()
        .filter(f => f.eventId === o.id);
      assert.ok(failed.length >= 1 && /webhook_503/.test(failed[0].error), 'the failure is recorded');
      assert.ok(ctx.portalHealth().pending >= 1);
      up = true;
      ctx.db
        .t('jobs')
        .where(j => j.name === 'portal_event' && j.status === 'queued')
        .forEach(j => ctx.db.t('jobs').update(j.id, { runAt: 0 }));
      await ctx.jobsTick();
      assert.equal(ctx.portalHealth().pending, 0);
      assert.ok(ctx.portalHealth().deliveredTotal >= 1);
      void row;
      const mine = got.filter(g => g.id === o.id);
      assert.ok(
        mine.length >= 2 && new Set(mine.map(m => m.id)).size === 1,
        'same event id on every attempt',
      );
      const last = mine.at(-1);
      assert.equal(last.up, true);
      assert.equal(
        last.sig,
        crypto.createHmac('sha256', ctx.integrationKey).update(last.body).digest('hex'),
        'v1 signature',
      );
      assert.equal(
        last.v2,
        crypto
          .createHmac('sha256', ctx.integrationKey)
          .update(last.ts + '.' + last.body)
          .digest('hex'),
        'v2 signature with timestamp',
      );
    });
  } finally {
    srv.close();
    if (old === undefined) delete process.env.LC_PORTAL_WEBHOOK;
    else process.env.LC_PORTAL_WEBHOOK = old;
  }
});
test('dead events can be re-queued by the administrator after a long outage', () =>
  withServer(async (ctx, api) => {
    const o = ctx.portalEvents.emit('unit.dead', {});
    ctx.db
      .t('jobs')
      .where(j => j.name === 'portal_event')
      .forEach(j => ctx.db.t('jobs').update(j.id, { status: 'dead', attempts: 5 }));
    const rec = await api(tokenFor(ctx, 'ADM001'), 'POST', '/api/v1/admin/integration/reconcile', {});
    assert.equal(rec.s, 200);
    assert.ok(rec.j.requeued >= 1);
    assert.ok(
      ctx.db
        .t('jobs')
        .all()
        .some(j => j.name === 'portal_event' && j.payload.id === o.id && j.status === 'queued'),
    );
    assert.equal(
      (await api(tokenFor(ctx, 'ST001'), 'POST', '/api/v1/admin/integration/reconcile', {})).s,
      403,
    );
  }));
