// Known-answer tests for B8-099..B8-112 (operations).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mkClass, mkSess, mkLive, ended, HOUR, DAY } from '../lib/mk8.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  const T = n => ctx.db.t(n);
  const A = (p, tok = adm.token) => call(tok, 'GET', p);
  const now = Date.now();
  const uid = e => ctx.identity.ensure(e).id;
  const run = id => ctx.kit.automations.get(id).run(true);
  const imp = f => import('../../src/services/b8/218-ops/' + f);
  // B8-099
  const { forecast, dirSize } = await imp('b8-099-disk-fill-forecast.js');
  const MB = 1048576;
  const f1 = forecast(
    [0, 1, 2, 3].map(i => ({ ts: now + i * 86400000, bytes: 100 * MB + i * 50 * MB })),
    1000 * MB,
  );
  ok(
    f1.enough && f1.growthMbPerDay === 50 && f1.daysToFull === 20,
    'B8-099 50 MB/day, 1000 MB free → 20 days',
  );
  ok(
    !forecast(
      [
        { ts: now, bytes: 1 },
        { ts: now + 1000, bytes: 2 },
      ],
      5,
    ).enough &&
      forecast(
        [0, 1, 2].map(i => ({ ts: now + i * 86400000, bytes: 100 * MB })),
        5,
      ).daysToFull === null,
    'B8-099 too little history / no growth → no days',
  );
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b8d-'));
  fs.writeFileSync(path.join(tmp, 'a'), Buffer.alloc(1000));
  fs.mkdirSync(path.join(tmp, 's'));
  fs.writeFileSync(path.join(tmp, 's', 'b'), Buffer.alloc(234));
  ok(dirSize(tmp) === 1234, 'B8-099 dirSize counts nested files');
  let r = (await A('/api/v1/b8/ops/disk-forecast')).j.result;
  ok(
    r.samples >= 1 && r.dataMb > 0 && (await A('/api/v1/b8/ops/disk-forecast', tr.token)).s === 403,
    'B8-099 endpoint samples on first call, admin only',
  );
  // B8-100
  const { growth } = await imp('b8-100-table-growth-watcher.js');
  const g = growth({ a: 100, b: 1000, c: 0 }, { a: 400, b: 1100, c: 150, d: 10 });
  ok(
    g.map(x => x.table).join() === 'a,c' && g[0].pct === 300 && g[1].pct === null,
    'B8-100 jump of 300 rows and empty→150 flagged, +10% and tiny new table not',
  );
  const S100 = T('b8_table_counts');
  S100.all().forEach(x => S100.remove(x.id));
  S100.insert({ day: '2000-01-01', counts: { sessions: 0, users: ctx.db.t('users').count() } });
  await run('table-growth-watcher');
  r = (await A('/api/v1/b8/ops/table-growth?minRows=1')).j;
  ok(
    r.baseline === '2000-01-01' &&
      r.rows.some(x => x.table === 'sessions' && x.before === 0) &&
      !r.rows.some(x => x.table === 'users'),
    'B8-100 live run compares today with the old snapshot',
  );
  // B8-101
  const { diffTree, hashTree } = await imp('b8-101-static-asset-integrity.js');
  ok(
    JSON.stringify(diffTree({ a: '1', b: '2', c: '3' }, { a: '1', b: 'X', d: '4' })) ===
      JSON.stringify([
        { file: 'b', change: 'changed' },
        { file: 'c', change: 'removed' },
        { file: 'd', change: 'added' },
      ]),
    'B8-101 changed/removed/added',
  );
  ok(Object.keys(hashTree(tmp)).sort().join() === 'a,s/b', 'B8-101 hashTree relative paths');
  ok(/No baseline/.test((await A('/api/v1/b8/ops/asset-integrity')).j.summary), 'B8-101 no baseline yet');
  const ac = await call(adm.token, 'POST', '/api/v1/b8/ops/asset-integrity/accept', {});
  ok(
    ac.s === 200 && ac.j.result.files > 5 && (await A('/api/v1/b8/ops/asset-integrity')).j.rows.length === 0,
    'B8-101 accept then clean',
  );
  const probeF = path.join(ctx.cfg.frontendDir, 'zz-b8-probe.txt');
  fs.writeFileSync(probeF, 'one');
  ok(
    (await A('/api/v1/b8/ops/asset-integrity')).j.rows.some(
      x => x.file === 'zz-b8-probe.txt' && x.change === 'added',
    ),
    'B8-101 new served file detected',
  );
  await call(adm.token, 'POST', '/api/v1/b8/ops/asset-integrity/accept', {});
  fs.writeFileSync(probeF, 'two');
  ok(
    (await A('/api/v1/b8/ops/asset-integrity')).j.rows.some(x => x.change === 'changed'),
    'B8-101 altered file detected',
  );
  fs.rmSync(probeF);
  ok(
    (await A('/api/v1/b8/ops/asset-integrity')).j.rows.some(x => x.change === 'removed'),
    'B8-101 removed file detected',
  );
  await call(adm.token, 'POST', '/api/v1/b8/ops/asset-integrity/accept', {});
  ok(
    (await call(tr.token, 'POST', '/api/v1/b8/ops/asset-integrity/accept', {})).s === 403,
    'B8-101 admin only',
  );
  // B8-102
  const hc = mkClass(ctx, { title: 'Stuck class' });
  const stuck = mkSess(ctx, hc, now - 6 * HOUR, now - 5 * HOUR, { status: 'live', as: now - 6 * HOUR }),
    fresh = mkSess(ctx, hc, now - 2 * HOUR, now - 1 * HOUR, { status: 'live', as: now - 2 * HOUR });
  await run('stuck-session-healer');
  ok(
    T('sessions').get(stuck.id).status === 'ended' && T('sessions').get(fresh.id).status === 'live',
    'B8-102 only the 5-hour-late session healed (grace 3 h)',
  );
  ok(
    T('b8_healed').count(h => h.sessionId === stuck.id && h.status === 'live' && h.hoursLate >= 5) === 1,
    'B8-102 healing recorded',
  );
  await run('stuck-session-healer');
  ok(T('b8_healed').count(h => h.sessionId === stuck.id) === 1, 'B8-102 idempotent');
  T('sessions').update(fresh.id, { status: 'ended' });
  // B8-103
  const { drift } = await imp('b8-103-automation-drift-auditor.js');
  const a0 = { enabled: true, everyMs: 60000, lastRunAt: now - 10 * 60000, runs: 3, errors: 0 };
  ok(
    /overdue/.test(drift(a0, now, 1e9)) &&
      drift({ ...a0, lastRunAt: now - 60000 }, now, 1e9) === null &&
      drift({ ...a0, lastRunAt: null }, now, 1e9) === 'has never run' &&
      drift({ ...a0, lastRunAt: null }, now, 1000) === null &&
      /failing/.test(drift({ ...a0, lastRunAt: now, runs: 4, errors: 5 }, now, 1e9)) &&
      drift({ ...a0, enabled: false }, now, 1e9) === null,
    'B8-103 overdue / never ran / failing / paused rules',
  );
  ctx.kit.every('zz-drift-probe', 1000, async () => 1, { title: 'probe' });
  ctx.kit.automations.get('zz-drift-probe').lastRunAt = now - 3600000;
  r = (await A('/api/v1/b8/ops/automation-drift')).j;
  ok(
    r.rows.some(x => x.id === 'zz-drift-probe' && /overdue/.test(x.problem)) && r.total > 50,
    'B8-103 endpoint finds the overdue automation',
  );
  ctx.kit.automations.delete('zz-drift-probe');
  // B8-104
  const { trend } = await imp('b8-104-memory-trend-monitor.js');
  const lin = Array.from({ length: 20 }, (_, i) => ({ ts: now + i * 600000, heap: 100 * MB + i * 10 * MB }));
  const tl = trend(lin);
  ok(
    tl.enough && tl.mbPerHour === 60 && tl.r2 === 1 && tl.suspect,
    'B8-104 +10 MB per 10 min = 60 MB/h, R² 1 → suspect',
  );
  const saw = Array.from({ length: 20 }, (_, i) => ({
    ts: now + i * 600000,
    heap: 100 * MB + (i % 2) * 30 * MB,
  }));
  ok(
    !trend(saw).suspect && !trend(lin.slice(0, 5)).enough,
    'B8-104 sawtooth is not a leak; <12 samples not judged',
  );
  T('b8_mem')
    .all()
    .forEach(x => T('b8_mem').remove(x.id));
  await run('memory-trend-monitor');
  r = (await A('/api/v1/b8/ops/memory-trend')).j;
  ok(
    r.trend.enough === false && /Collecting/.test(r.summary) && T('b8_mem').count() === 1,
    'B8-104 live run stores a sample',
  );
  // B8-105
  const { lint } = await imp('b8-105-config-sanity-linter.js');
  const bad = lint(
    {
      env: 'production',
      portalAdapter: 'sim',
      tokenTtlSec: 90000,
      allowedOrigins: ['*'],
      secrets: { tokenSecret: 'short' },
      hardLimit: 30,
      dataDir: '/x/data',
      root: '/x',
    },
    { LC_PUBLIC_URL: 'http://x', LC_LOGIN_RATE: '100' },
  );
  const keys = bad
    .map(x => x.severity + ':' + x.key)
    .sort()
    .join();
  ok(
    keys ===
      'error:LC_ORIGINS,error:LC_PORTAL,error:LC_TOKEN_SECRET,warn:LC_LOGIN_RATE,warn:LC_PUBLIC_URL,warn:LC_TOKEN_TTL,warn:hardLimit',
    'B8-105 production mis-config findings: ' + keys,
  );
  ok(
    lint(
      {
        env: 'development',
        portalAdapter: 'sim',
        tokenTtlSec: 28800,
        allowedOrigins: [],
        secrets: { tokenSecret: 'x'.repeat(64) },
        hardLimit: 21,
        dataDir: '/x/data',
        root: '/x',
      },
      {},
    ).length === 0,
    'B8-105 clean development config',
  );
  r = await A('/api/v1/b8/ops/config-lint');
  ok(
    r.s === 200 && Array.isArray(r.j.rows) && !JSON.stringify(r.j).includes(ctx.cfg.secrets.tokenSecret),
    'B8-105 endpoint never shows the secret',
  );
  // B8-106
  r = await call(adm.token, 'POST', '/api/v1/b8/ops/self-test', {});
  ok(
    r.s === 200 &&
      r.j.rows.length === 7 &&
      r.j.rows.find(x => x.check === 'ledger write/read').ok &&
      r.j.rows.find(x => x.check === 'data folder writable').ok &&
      r.j.rows.find(x => x.check === 'clock after 2026').ok &&
      r.j.rows.find(x => x.check === 'portal answers').ok,
    'B8-106 core checks pass: ' + JSON.stringify(r.j.rows.filter(x => !x.ok)),
  );
  ok(
    (await A('/api/v1/b8/ops/self-test')).j.at >= r.j.at - 1 &&
      (await call(tr.token, 'POST', '/api/v1/b8/ops/self-test', {})).s === 403,
    'B8-106 latest result stored, admin only',
  );
  // B8-107
  const dc = ctx.db.t('chat').insert({
    sessionId: 'sess-gone-b8',
    userId: uid('ST001'),
    name: 'x',
    role: 'student',
    text: 'orphan',
    kind: 'msg',
    ts: now,
  });
  const dq = T('questions').insert({
    sessionId: 'sess-gone-b8',
    userId: uid('ST001'),
    text: 'q',
    status: 'open',
  });
  r = (await A('/api/v1/b8/ops/dangling')).j;
  ok(
    r.rows.find(x => x.table === 'chat')?.orphans >= 1 &&
      r.rows.find(x => x.table === 'questions')?.orphans >= 1 &&
      !r.rows.some(x => x.table === 'sessions'),
    'B8-107 orphan chat and question found, sessions fine',
  );
  const mk1 = await call(adm.token, 'POST', '/api/v1/b8/ops/dangling/mark', {});
  ok(
    mk1.s === 200 &&
      mk1.j.result.marked >= 2 &&
      T('chat').get(dc.id).orphanedAt &&
      T('questions').get(dq.id).orphanedAt,
    'B8-107 mark stamps rows, deletes nothing',
  );
  ok(
    (await call(adm.token, 'POST', '/api/v1/b8/ops/dangling/mark', {})).j.result.marked === 0 &&
      (await A('/api/v1/b8/ops/dangling')).j.rows.every(x => x.marked === x.orphans),
    'B8-107 mark idempotent',
  );
  ctx.db.t('chat').remove(dc.id);
  T('questions').remove(dq.id);
  // B8-108
  const KV = T('kv');
  const old = KV.get('b3rollout');
  const flagsV = { 'zz-old-100': 100, 'zz-old-0': 0, 'zz-mid': 40 };
  if (old) KV.update('b3rollout', { v: { ...old.v, ...flagsV } });
  else KV.insert({ id: 'b3rollout', v: flagsV });
  await run('flag-staleness-audit');
  r = (await A('/api/v1/b8/ops/flag-staleness?days=30')).j;
  ok(r.rows.length === 0, 'B8-108 brand-new flags are not stale');
  const FS = T('b8_flag_seen');
  for (const x of FS.where(x => x.flag.startsWith('zz-')))
    FS.update(x.id, { since: now - (x.flag === 'zz-mid' ? 40 : 90) * DAY });
  r = (await A('/api/v1/b8/ops/flag-staleness?days=30')).j;
  const by = n => r.rows.find(x => x.flag === n);
  ok(
    by('zz-old-100')?.days === 90 &&
      /Remove the flag/.test(by('zz-old-100').advice) &&
      /never reaches/.test(by('zz-old-0').advice) &&
      /stalled/.test(by('zz-mid').advice) &&
      r.rows[0].days >= r.rows[r.rows.length - 1].days,
    'B8-108 advice per flag state, oldest first',
  );
  KV.get('b3rollout') &&
    KV.update('b3rollout', {
      v: Object.fromEntries(Object.entries(KV.get('b3rollout').v).filter(([k]) => !k.startsWith('zz-'))),
    });
  FS.where(x => x.flag.startsWith('zz-')).forEach(x => FS.remove(x.id));
  // B8-109
  const { backoff } = await imp('b8-109-webhook-retry-planner.js');
  ok(
    backoff(0) === 30000 && backoff(3) === 240000 && backoff(20) === 3600000,
    'B8-109 back-off 30 s doubling capped at 1 h',
  );
  const PO = T('portal_outbox'),
    JB = T('jobs');
  const o1 = PO.insert({ type: 'zz.a', payload: {}, status: 'retrying', attempts: 2 }),
    o2 = PO.insert({ type: 'zz.b', payload: {}, status: 'retrying', attempts: 5 }),
    o3 = PO.insert({ type: 'zz.c', payload: {}, status: 'delivered', attempts: 1 });
  const j1 = JB.insert({
      name: 'portal_event',
      payload: { id: o1.id },
      status: 'queued',
      attempts: 2,
      runAt: now + 120000,
    }),
    j2 = JB.insert({ name: 'portal_event', payload: { id: o2.id }, status: 'dead', attempts: 8, runAt: now });
  r = (await A('/api/v1/b8/ops/webhook-plan')).j;
  const p1 = r.rows.find(x => x.id === o1.id),
    p2 = r.rows.find(x => x.id === o2.id);
  ok(
    p1.job === 'queued' &&
      p1.nextInSec > 100 &&
      p1.backoffSec === 120 &&
      p2.job === 'dead' &&
      !r.rows.some(x => x.id === o3.id),
    'B8-109 plan rows: queued with ETA, dead flagged, delivered hidden',
  );
  const dead0 = JB.where(j => j.name === 'portal_event' && j.status === 'dead').filter(
    j => PO.get(j.payload.id) && PO.get(j.payload.id).status !== 'delivered',
  );
  const rq = await call(adm.token, 'POST', '/api/v1/b8/ops/webhook-plan/requeue', {});
  const j2n = JB.get(j2.id);
  ok(
    rq.s === 200 &&
      rq.j.result.requeued === dead0.length &&
      j2n.status === 'queued' &&
      j2n.attempts === 0 &&
      JB.get(j1.id).status === 'queued',
    'B8-109 dead job requeued, others untouched',
  );
  ok(
    (await call(adm.token, 'POST', '/api/v1/b8/ops/webhook-plan/requeue', {})).j.result.requeued === 0,
    'B8-109 second requeue finds nothing',
  );
  [o1, o2, o3].forEach(o => PO.remove(o.id));
  [j1, j2].forEach(j => JB.remove(j.id));
  // B8-110
  const { shape, compare } = await imp('b8-110-portal-payload-drift.js');
  ok(
    JSON.stringify(compare(shape({ a: 1, b: 'x', c: [] }), shape({ a: '1', c: [], d: true }))) ===
      JSON.stringify([
        { field: 'a', change: 'type changed', was: 'number', now: 'string' },
        { field: 'b', change: 'removed', was: 'string', now: '—' },
        { field: 'd', change: 'added', was: '—', now: 'boolean' },
      ]),
    'B8-110 compare rules',
  );
  ok(/No baseline/.test((await A('/api/v1/b8/ops/portal-drift')).j.summary), 'B8-110 no baseline');
  await call(adm.token, 'POST', '/api/v1/b8/ops/portal-drift/accept', {});
  ok((await A('/api/v1/b8/ops/portal-drift')).j.rows.length === 0, 'B8-110 accepted shape shows no drift');
  const KVs = KV.get('b8:portalshape');
  KV.update('b8:portalshape', { v: { ...KVs.v, cohort: { ...KVs.v.cohort, legacyField: 'string' } } });
  r = (await A('/api/v1/b8/ops/portal-drift')).j;
  ok(
    r.rows.some(x => x.call === 'cohort' && x.field === 'legacyField' && x.change === 'removed'),
    'B8-110 field missing from the portal reported',
  );
  await call(adm.token, 'POST', '/api/v1/b8/ops/portal-drift/accept', {});
  // B8-111
  const live = mkLive(ctx, { title: 'Census live' });
  const ended1 = ended(ctx, mkClass(ctx, { title: 'Census ended' }), now - 3 * HOUR);
  const conns = (sid, u, n) => {
    const set = ctx.rt.clients.get(sid) || new Set();
    for (let i = 0; i < n; i++) set.add({ userId: u, sid, res: { end() {} } });
    ctx.rt.clients.set(sid, set);
  };
  conns(live.s.id, uid('ST001'), 5);
  conns(live.s.id, uid('ST002'), 1);
  conns(ended1.id, uid('ST003'), 2);
  r = (await A('/api/v1/b8/ops/connections')).j;
  ok(
    r.rows.some(x => x.problem === 'many connections' && x.count === 5) &&
      r.rows.some(x => x.problem === 'open after the class ended' && x.count === 2) &&
      r.total >= 8 &&
      r.rows.length >= 2,
    'B8-111 5 connections by one person and 2 left on an ended class flagged',
  );
  ctx.rt.clients.delete(live.s.id);
  ctx.rt.clients.delete(ended1.id);
  // B8-112
  const { pctile, probe } = await imp('b8-112-write-latency-probe.js');
  ok(
    pctile([5, 1, 9, 3, 7], 50) === 5 &&
      pctile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95) === 10 &&
      pctile([], 50) === null,
    'B8-112 percentiles',
  );
  const ms = probe(tmp);
  ok(
    ms > 0 && ms < 5000 && !fs.existsSync(path.join(tmp, '.b8-probe')),
    'B8-112 probe times a real fsync write and cleans up',
  );
  T('b8_write_ms')
    .all()
    .forEach(x => T('b8_write_ms').remove(x.id));
  for (let i = 0; i < 12; i++) T('b8_write_ms').insert({ ts: now + i, ms: i === 11 ? 900 : 20 });
  r = (await A('/api/v1/b8/ops/write-latency')).j;
  ok(r.rows.length === 1 && r.stats.p95 === 900, 'B8-112 slow p95 flagged');
  T('b8_write_ms')
    .all()
    .forEach(x => T('b8_write_ms').remove(x.id));
  fs.rmSync(tmp, { recursive: true, force: true });
}
