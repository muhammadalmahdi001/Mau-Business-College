// Targeted tests for B7-001..B7-012 (operations). Expected values are computed independently of the service code.
import fs from 'node:fs';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1, live, lastIct } = W;
  const A = (m, p, b) => call(adm.token, m, p, b);
  const run = id => ctx.kit.automations.get(id).run(true);
  // B7-001
  const BT = ctx.db.t('b7_boots');
  ok(BT.all().length >= 1, 'B7-001 this boot was recorded');
  for (let i = 0; i < 3; i++) BT.insert({ at: Date.now(), pid: 1, node: 'x', env: 'test' });
  await run('restart-loop-detector');
  ok(
    ctx.db
      .t('b3_alerts')
      .all()
      .some(a => a.kind === 'ops.restart_loop' && /restarts in the last/.test(a.text)),
    'B7-001 burst of boots raises the alert',
  );
  for (const x of BT.all().slice(1)) BT.remove(x.id);
  // B7-002
  const { verifyTail } = await import('../../src/services/b7/111-ops/b7-002-unclean-shutdown-detector.js');
  const ev = ctx.audit.read();
  ok(verifyTail(ev, Infinity).ok, 'B7-002 real ledger verifies');
  const bad = JSON.parse(JSON.stringify(ev));
  bad[Math.floor(bad.length / 2)].payload = { x: 1 };
  ok(!verifyTail(bad, Infinity).ok, 'B7-002 edited ledger copy fails');
  ok(
    fs.existsSync(ctx.cfg.dataDir + '/run-state.json') &&
      JSON.parse(fs.readFileSync(ctx.cfg.dataDir + '/run-state.json', 'utf8')).clean === false,
    'B7-002 run-state marked not clean while running',
  );
  const sd = await A('GET', '/api/v1/b7/ops/shutdowns');
  ok(sd.s === 200 && Array.isArray(sd.j.history), 'B7-002 history route');
  // B7-003
  await A('POST', '/api/v1/b7/ops/config-history/rollback', { eventId: 'no-such-event' });
  ctx.b7.flushRouteCounters();
  const rc = (await A('GET', '/api/v1/b7/ops/route-counters?hours=1')).j;
  const row = rc.rows.find(r => r.route === '/api/v1/b7/ops/config-history/rollback');
  ok(
    row && row.e4 === 1 && row.n === 1,
    'B7-003 counts requests and 4xx per route template: ' + JSON.stringify(row),
  );
  const hr = ctx.db.t('b7_route_hourly').all();
  ok(hr.length > 0 && hr.every(x => x.n >= x.e4 + x.e5), 'B7-003 persisted hourly rows consistent');
  // B7-004
  const cfgPath = '/api/v1/b3/auto/restart-loop-detector/config';
  const before = (await A('GET', '/api/v1/b3/auto/restart-loop-detector/status')).j;
  const r1 = await A('PUT', cfgPath, { maxBoots: 9 });
  ok(r1.s === 200, 'B7-004 setup: config changed ' + r1.s);
  const h = (await A('GET', '/api/v1/b7/ops/config-history?automation=restart-loop-detector')).j;
  const ev1 = h.rows[0];
  ok(
    ev1 && /maxBoots/.test(ev1.changed),
    'B7-004 change visible with changed key: ' + JSON.stringify(ev1 && ev1.changed),
  );
  const rb = await A('POST', '/api/v1/b7/ops/config-history/rollback', { eventId: ev1.eventId });
  ok(
    rb.s === 200 && rb.j.config.maxBoots === 3,
    'B7-004 rollback restores earlier value: ' + JSON.stringify(rb.j),
  );
  // B7-005
  ok((await A('GET', '/api/v1/b7/ops/route-diff')).j.baseline === false, 'B7-005 no baseline at first');
  ok((await A('POST', '/api/v1/b7/ops/route-baseline')).s === 200, 'B7-005 baseline approved');
  ok((await A('GET', '/api/v1/b7/ops/route-diff')).j.rows.length === 0, 'B7-005 identical table has no diff');
  const kv = ctx.db.t('kv').get('b7:route-baseline');
  const routes = { ...kv.v.routes, 'GET /api/v1/gone': { key: 'GET /api/v1/gone', need: 'any', roles: '' } };
  routes['GET /api/v1/b7/ops/readiness'] = { ...routes['GET /api/v1/b7/ops/readiness'], need: 'admin' };
  routes['GET /api/v1/b7/me/since-last-visit'] = {
    ...routes['GET /api/v1/b7/me/since-last-visit'],
    need: 'admin',
  };
  ctx.db.t('kv').update('b7:route-baseline', { v: { ...kv.v, routes } });
  const d = (await A('GET', '/api/v1/b7/ops/route-diff')).j;
  ok(
    d.rows.some(x => x.change === 'removed' && x.route === 'GET /api/v1/gone') &&
      d.rows.some(x => x.change === 'loosened' && /since-last-visit/.test(x.route)),
    'B7-005 removed and loosened routes found: ' + JSON.stringify(d.rows),
  );
  await A('POST', '/api/v1/b7/ops/route-baseline');
  // B7-006
  const { checkRender } = await import('../../src/services/b7/111-ops/b7-006-ui-contract-verifier.js');
  ok(
    checkRender({ type: 'table', rows: 'a.b', cols: [{ key: 'x' }] }, { a: { b: [{ y: 1 }] } }).length === 1,
    'B7-006 missing column detected',
  );
  ok(
    checkRender({ type: 'kv', path: 'p' }, { p: { q: 1 } }).length === 0 &&
      checkRender({ type: 'list', path: 'p' }, { p: 5 }).length === 1,
    'B7-006 kv ok, non-list detected',
  );
  const uc = (await A('POST', '/api/v1/b7/ui-contract/run', { limit: 600 })).j;
  ok(uc.checked > 100, 'B7-006 checked ' + uc.checked + ' actions');
  const mine = uc.failures.filter(f => /^B7-/.test(f.code));
  ok(mine.length === 0, 'B7-006 no B7 screen contract failures: ' + JSON.stringify(mine.slice(0, 5)));
  // B7-007
  const rd = (await A('GET', '/api/v1/b7/ops/readiness')).j;
  ok(
    rd.ready === false &&
      rd.checks.some(c => c.check === 'Production mode' && c.level === 'fail') &&
      rd.checks.some(c => c.check === 'Demo password disabled' && c.level === 'fail'),
    'B7-007 dev instance is not ready: ' + rd.verdict,
  );
  ok(
    rd.checks.every(c => ['pass', 'warn', 'fail'].includes(c.level)) && rd.checks[0].level === 'fail',
    'B7-007 failures listed first',
  );
  // B7-008
  ctx.route('GET', '/api/v1/b7/test/slow', { need: 'admin' }, async () => {
    await new Promise(r => setTimeout(r, 1600));
    return { late: true };
  });
  await A('PUT', '/api/v1/b7/ops/deadline', { timeoutMs: 1000 });
  const slow = await A('GET', '/api/v1/b7/test/slow');
  ok(slow.s === 503 && slow.j.error === 'request_timeout', 'B7-008 slow handler answered 503: ' + slow.s);
  await A('PUT', '/api/v1/b7/ops/deadline', { timeoutMs: 20000 });
  ok((await A('GET', '/api/v1/b7/ops/deadline')).j.timedOut >= 1, 'B7-008 timeout counted');
  // B7-009
  const sid = live.session.id;
  ctx.audit.append({ type: 'b7.test.event', sessionId: sid, payload: { n: 1 } });
  ctx.audit.append({ type: 'b7.test.event', sessionId: sid, payload: { n: 2 } });
  const viaIdx = ctx.b7.ledgerBySession(sid, 100000).map(e => e.seq),
    full = ctx.audit
      .read()
      .filter(e => e.sessionId === sid)
      .map(e => e.seq);
  ok(
    viaIdx.length > 0 && JSON.stringify(viaIdx) === JSON.stringify(full),
    `B7-009 index equals full scan (${viaIdx.length} events)`,
  );
  const lr = (await A('GET', `/api/v1/b7/ops/ledger-index`)).j;
  ok(lr.indexed === ctx.audit.read().length, 'B7-009 index counts every event');
  ok(
    (await call(W.tr.token, 'GET', `/api/v1/sessions/${sid}/b7/ledger?limit=2`)).j.events.length === 2,
    'B7-009 per-class route limits',
  );
  ok(ctx.b7.ledgerByType('b7.test.event').length === 2, 'B7-009 by-type read');
  // B7-010
  ctx.log.info('b7-marker-' + 4242, { k: 1 });
  await new Promise(r => setTimeout(r, 400));
  const lg = (await A('GET', '/api/v1/b7/ops/logs?q=b7-marker-4242&sinceMin=5')).j;
  ok(
    lg.lines.length >= 1 && lg.lines[0].level === 'info',
    'B7-010 log search finds the line: ' + JSON.stringify(lg).slice(0, 160),
  );
  // B7-011
  const { compose } = await import('../../src/services/b7/111-ops/b7-011-admin-daily-brief.js');
  const cp = compose(ctx);
  ok(
    typeof cp.classesToday === 'number' && cp.openAlerts === ctx.db.t('b3_alerts').count(a => !a.ackAt),
    'B7-011 brief counts match the tables',
  );
  ctx.kit.cfg('admin-daily-brief', {}).set({ hour: 0, minute: 0 });
  await run('admin-daily-brief');
  ok(
    ctx.db.t('b7_briefs').all().length === 1 &&
      ctx.db
        .t('notifications')
        .all()
        .some(n => n.type === 'ops.brief'),
    'B7-011 brief stored and sent',
  );
  await run('admin-daily-brief');
  ok(ctx.db.t('b7_briefs').all().length === 1, 'B7-011 sent once per day');
  // B7-012
  const Q = ctx.db.t('quality');
  const old = Date.now() - 8 * 3600000;
  for (const v of [10, 20, 30, 40, 100])
    Q.insert({
      sessionId: 'roll-test',
      userId: 'u1',
      rttMs: v,
      lossPct: 1,
      kbps: 500,
      tier: v > 90 ? 'poor' : 'good',
      ts: old,
    });
  await run('telemetry-rollup');
  const hr2 = ctx.db.t('b7_quality_hourly').find(x => x.sessionId === 'roll-test');
  ok(
    hr2 && hr2.n === 5 && hr2.p95Rtt === 88 && hr2.poor === 1 && hr2.rttSum === 200,
    'B7-012 hourly aggregate: ' + JSON.stringify(hr2),
  );
  ok(
    Q.where(q => q.sessionId === 'roll-test').every(q => q.rolled),
    'B7-012 raw rows marked',
  );
  await run('telemetry-rollup');
  ok(
    ctx.db.t('b7_quality_hourly').find(x => x.sessionId === 'roll-test').n === 5,
    'B7-012 not counted twice',
  );
}
