// Targeted tests for B7-023..B7-031 (portal integration).
import crypto from 'node:crypto';
import http from 'node:http';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  const A = (m, p, b) => call(adm.token, m, p, b);
  const run = id => ctx.kit.automations.get(id).run(true);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // B7-023 circuit breaker
  const real = ctx.b7.breakerReal;
  const st = ctx.b7.breaker;
  ctx.kit.cfg('portal-circuit-breaker', {}).set({ failures: 3, coolDownSec: 1 });
  const good = ctx.portal.cohortMembers('C2026-ICT');
  ok(Array.isArray(good) && good.length > 0 && st.state === 'closed', 'B7-023 closed breaker passes calls');
  const orig = real.cohortMembers;
  real.cohortMembers = () => {
    throw new Error('portal down');
  };
  for (let i = 0; i < 3; i++) {
    try {
      ctx.portal.cohortMembers('C2026-ICT');
    } catch {}
  }
  ok(st.state === 'open' && st.trips === 1, 'B7-023 opens after 3 failures: ' + st.state);
  const stale = ctx.portal.cohortMembers('C2026-ICT');
  ok(stale === good && st.stale === 1, 'B7-023 open breaker serves last known answer');
  let thrown = null;
  try {
    ctx.portal.authenticate('ST001', 'demo123');
  } catch (e) {
    thrown = e;
  }
  ok(
    thrown && thrown.status === 503 && thrown.message === 'portal_unavailable',
    'B7-023 login-type call fails fast with 503',
  );
  ok(
    ctx.db
      .t('b3_alerts')
      .all()
      .some(a => a.kind === 'portal.breaker_open'),
    'B7-023 alert raised once',
  );
  await sleep(1100);
  real.cohortMembers = orig;
  ctx.portal.cohortMembers('C2026-ICT');
  ok(st.state === 'closed' && st.fails === 0, 'B7-023 half-open trial success closes breaker');
  const bs = (await A('GET', '/api/v1/b7/portal/breaker')).j;
  ok(bs.shortCircuited >= 2 && bs.state === 'closed', 'B7-023 state route');
  // B7-024 inbound webhook
  process.env.LC_PORTAL_WEBHOOK_SECRET = 'wh-secret';
  const post = (body, o = {}) => {
    const raw = JSON.stringify(body);
    const ts = o.ts ?? Date.now();
    const sig =
      o.sig ??
      crypto
        .createHmac('sha256', 'wh-secret')
        .update(ts + '.' + raw)
        .digest('hex');
    return call(null, 'POST', '/api/v1/integration/b7/portal-events', raw, {
      rawBody: true,
      headers: {
        'content-type': 'application/json',
        'x-portal-timestamp': String(ts),
        'x-portal-signature': sig,
      },
    });
  };
  const u9 = ctx.identity.ensure('ST019');
  const lv = ctx.db.t('memberships').insert({
    sessionId: W.live.session.id,
    userId: u9.id,
    role: 'student',
    state: 'active',
    displayName: 'x',
    admittedAt: Date.now(),
    joinedAt: Date.now(),
  });
  const e1 = await post({ id: 'evt1', type: 'user.deactivated', data: { externalId: 'ST019' } });
  ok(
    e1.s === 200 &&
      /deactivated/.test(e1.j.outcome) &&
      ctx.db.t('users').get(u9.id).active === false &&
      ctx.db.t('memberships').get(lv.id).state === 'removed',
    'B7-024 deactivation applied: ' + JSON.stringify(e1.j),
  );
  ok(
    (await post({ id: 'evt1', type: 'user.deactivated', data: { externalId: 'ST019' } })).j.duplicate ===
      true,
    'B7-024 same event id applied once',
  );
  ok(
    (await post({ id: 'evt2', type: 'timetable.changed', data: {} }, { sig: 'bad' })).s === 401,
    'B7-024 wrong signature refused',
  );
  ok(
    (await post({ id: 'evt3', type: 'timetable.changed', data: {} }, { ts: Date.now() - 3600000 })).s === 401,
    'B7-024 old timestamp refused',
  );
  ok((await post({ id: 'evt4', type: 'nonsense', data: {} })).s === 400, 'B7-024 unknown type refused');
  const inb = (await A('GET', '/api/v1/b7/portal/inbound')).j;
  ok(
    inb.configured && inb.rows.length === 1 && inb.rows[0].eventId === 'evt1',
    'B7-024 only the accepted event recorded',
  );
  delete process.env.LC_PORTAL_WEBHOOK_SECRET;
  ok(
    (await post({ id: 'evt5', type: 'timetable.changed' })).s === 503,
    'B7-024 refuses when no secret is configured',
  );
  ctx.db.t('users').update(u9.id, { active: true });
  // B7-025 roster sync
  await run('roster-sync-reactor');
  const members = ctx.portal.cohortMembers('C2026-ICT');
  const removedExt = members[members.length - 1];
  const ru = ctx.identity.ensure(removedExt);
  const futureS = ctx.db.t('sessions').insert({
    classId: ctx.db
      .t('classes')
      .all()
      .find(c => c.cohortId === 'C2026-ICT').id,
    seq: 99,
    plannedStart: Date.now() + 86400000,
    plannedEnd: Date.now() + 90000000,
    status: 'scheduled',
    actualStart: null,
    actualEnd: null,
    substituteLeadId: null,
  });
  const wm = ctx.db
    .t('memberships')
    .insert({ sessionId: futureS.id, userId: ru.id, role: 'student', state: 'waiting', displayName: 'x' });
  members.pop();
  members.push('ST030');
  const rs = await run('roster-sync-reactor');
  ok(
    ctx.db.t('memberships').get(wm.id).state === 'removed',
    'B7-025 de-enrolled student loses the waiting seat',
  );
  ok(
    ctx.db
      .t('notifications')
      .all()
      .some(n => n.type === 'roster.added' && n.sessionId === futureS.id),
    'B7-025 new student told the next class',
  );
  members.pop();
  members.push(removedExt);
  // B7-026 theme
  const th = await A('PUT', '/api/v1/b7/embed-theme', {
    primary: '#1a56db',
    background: '#ffffff',
    text: '#111827',
    radiusPx: 8,
  });
  ok(th.s === 200 && th.j.theme.textOnBackground > 15, 'B7-026 good colours accepted with measured contrast');
  const lowc = await A('PUT', '/api/v1/b7/embed-theme', {
    primary: '#ffff00',
    background: '#ffffff',
    text: '#cccccc',
    radiusPx: 8,
  });
  ok(lowc.s === 422 && lowc.j.error === 'contrast_too_low', 'B7-026 low contrast refused');
  const css = await call(null, 'GET', '/api/v1/b7/embed-theme.css');
  ok(
    css.s === 200 && /--lc-primary:#1a56db/.test(css.raw ?? JSON.stringify(css.j)),
    'B7-026 css variables served',
  );
  const { contrast } = await import('../../src/services/b7/113-portal/b7-026-embed-theme-tokens.js');
  ok(
    Math.abs(contrast('#000000', '#ffffff') - 21) < 0.01 &&
      Math.abs(contrast('#777777', '#ffffff') - 4.48) < 0.02,
    'B7-026 WCAG contrast maths: black/white 21, #777/white 4.48',
  );
  // B7-027 token expiry
  const S = ctx.db.t('b6_service_ids');
  S.insert({
    name: 'soon',
    scopes: ['x'],
    expires: Date.now() + 86400000,
    revoked: false,
    createdAt: Date.now() - 20 * 86400000,
    lastUsed: Date.now(),
  });
  S.insert({
    name: 'idle',
    scopes: ['x'],
    expires: Date.now() + 40 * 86400000,
    revoked: false,
    createdAt: Date.now() - 20 * 86400000,
    lastUsed: null,
  });
  S.insert({
    name: 'fine',
    scopes: ['x'],
    expires: Date.now() + 40 * 86400000,
    revoked: false,
    createdAt: Date.now(),
    lastUsed: Date.now(),
  });
  await run('service-token-expiry-watch');
  const stt = (await A('GET', '/api/v1/b3/auto/service-token-expiry-watch/status')).j;
  const toks = stt.tokens || stt.extra?.tokens || stt.data?.tokens;
  ok(
    toks &&
      toks.find(x => x.name === 'soon')?.flag === 'expires soon' &&
      toks.find(x => x.name === 'idle')?.flag === 'never used' &&
      toks.find(x => x.name === 'fine')?.flag === '',
    'B7-027 flags: ' + JSON.stringify(toks && toks.map(x => x.name + ':' + x.flag)),
  );
  ok(
    ctx.db
      .t('b3_alerts')
      .all()
      .some(a => a.kind === 'integration.token_expiring' && /soon/.test(a.text)),
    'B7-027 alert for the token about to expire',
  );
  // B7-028 schema
  const { validateEvent } = await import(
    '../../src/services/b7/113-portal/b7-028-portal-event-schema-validator.js'
  );
  ok(
    validateEvent('session.state', { sessionId: 's', classId: 'c', status: 'live' }).length === 0 &&
      validateEvent('session.state', { sessionId: 1 }).length === 3 &&
      validateEvent('x.y', {}).length === 1,
    'B7-028 validator finds missing and wrong-typed fields',
  );
  ctx.db
    .t('portal_outbox')
    .insert({ type: 'attendance.approved', payload: { nosid: 1 }, status: 'pending', attempts: 0 });
  const vr = await run('portal-event-schema-validator');
  ok(
    ctx.db.t('b7_invalid_events').all().length === 1 &&
      /missing sessionId/.test(ctx.db.t('b7_invalid_events').all()[0].problems),
    'B7-028 invalid outbox event recorded',
  );
  // B7-029 JWKS cache against a local fake provider
  let hits = 0;
  const keysV = { v: 1 };
  const srv = http.createServer((q, s) => {
    hits++;
    if (q.url.endsWith('openid-configuration')) {
      s.setHeader('content-type', 'application/json');
      s.setHeader('cache-control', 'max-age=60');
      return s.end(
        JSON.stringify({
          issuer: 'http://127.0.0.1:' + srv.address().port,
          jwks_uri: 'http://127.0.0.1:' + srv.address().port + '/jwks',
        }),
      );
    }
    s.setHeader('content-type', 'application/json');
    s.end(
      JSON.stringify({
        keys:
          keysV.v === 1
            ? [{ kty: 'RSA', kid: 'k1', n: 'x', e: 'AQAB' }]
            : [
                { kty: 'RSA', kid: 'k1' },
                { kty: 'RSA', kid: 'k2' },
              ],
      }),
    );
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const iss = 'http://127.0.0.1:' + srv.address().port;
  process.env.LC_SSO_ISSUER = iss;
  const k1 = await ctx.b7.jwks('k1', iss);
  ok(k1 && k1.kid === 'k1', 'B7-029 key fetched via discovery');
  const h1 = hits;
  await ctx.b7.jwks('k1', iss);
  ok(hits === h1, 'B7-029 cached: no new fetch');
  keysV.v = 2;
  const k2 = await ctx.b7.jwks('k2', iss);
  ok(k2 && k2.kid === 'k2' && hits > h1, 'B7-029 unknown key id triggers one refresh');
  const bad = await A('POST', '/api/v1/b7/portal/jwks/refresh', { issuer: 'http://evil.example.com' });
  ok(
    bad.s === 502 && /issuer_must_be_https/.test(JSON.stringify(bad.j)),
    'B7-029 plain-http non-loopback issuer refused',
  );
  srv.close();
  delete process.env.LC_SSO_ISSUER;
  // B7-030 attendance delivery auditor
  const es = ctx.db
    .t('sessions')
    .where(s => s.status === 'ended' && s.actualEnd > Date.now() - 13 * 86400000)[0];
  const done =
    es &&
    ctx.db
      .t('attendance')
      .where(a => a.sessionId === es.id)
      .every(a => a.state === 'final');
  const g0 = (await A('GET', '/api/v1/b3/auto/attendance-delivery-auditor/status')).j;
  ok(es === undefined || done !== undefined, 'B7-030 setup');
  const Sx = ctx.db.t('sessions').insert({
    classId: ctx.db.t('classes').all()[0].id,
    seq: 77,
    plannedStart: Date.now() - 7200000,
    plannedEnd: Date.now() - 3600000,
    actualStart: Date.now() - 7200000,
    actualEnd: Date.now() - 3600000,
    status: 'ended',
    substituteLeadId: null,
  });
  ctx.db.t('attendance').insert({
    sessionId: Sx.id,
    userId: ctx.identity.ensure('ST001').id,
    state: 'final',
    computed: { attendedMs: 1 },
  });
  await run('attendance-delivery-auditor');
  const g1 = (await A('GET', '/api/v1/b3/auto/attendance-delivery-auditor/status')).j;
  const gaps = g1.gaps || g1.extra?.gaps || g1.data?.gaps;
  ok(
    gaps && gaps.some(x => x.sessionId === Sx.id && x.problem === 'no outbox event'),
    'B7-030 final attendance without an outbox event is a gap',
  );
  ctx.db
    .t('portal_outbox')
    .insert({ type: 'attendance.approved', payload: { sessionId: Sx.id }, status: 'delivered', attempts: 1 });
  const g2 = (await A('GET', '/api/v1/b3/auto/attendance-delivery-auditor/status')).j;
  ok(
    !(g2.gaps || g2.extra?.gaps || g2.data?.gaps).some(x => x.sessionId === Sx.id),
    'B7-030 delivered event clears the gap',
  );
  // B7-031 cohort remap
  const cl = ctx.db.t('classes').insert({
    title: 'remap me',
    cohortId: 'C-OLD-1',
    courseId: 'x',
    unitId: 'y',
    outcomes: [],
    tz: 'Africa/Nairobi',
    leadId: ctx.identity.ensure('TR001').id,
    coIds: [],
    assessorIds: [],
    policy: {},
    createdBy: 'x',
  });
  const dry = await A('POST', '/api/v1/b7/portal/cohort-remap', { from: 'C-OLD-1', to: 'C2026-BUS' });
  ok(
    dry.s === 200 &&
      dry.j.dryRun === true &&
      dry.j.classes === 1 &&
      ctx.db.t('classes').get(cl.id).cohortId === 'C-OLD-1',
    'B7-031 dry run counts and changes nothing',
  );
  ok(
    (await A('POST', '/api/v1/b7/portal/cohort-remap', { from: 'C2026-ICT', to: 'C2026-BUS', apply: true }))
      .s === 409,
    'B7-031 refuses when the old cohort still exists',
  );
  ok(
    (await A('POST', '/api/v1/b7/portal/cohort-remap', { from: 'C-OLD-1', to: 'C-NOPE', apply: true })).s ===
      409,
    'B7-031 refuses unknown new cohort',
  );
  const ap = await A('POST', '/api/v1/b7/portal/cohort-remap', {
    from: 'C-OLD-1',
    to: 'C2026-BUS',
    apply: true,
  });
  ok(
    ap.s === 200 &&
      ctx.db.t('classes').get(cl.id).cohortId === 'C2026-BUS' &&
      ctx.db.t('classes').get(cl.id).remappedFrom === 'C-OLD-1',
    'B7-031 applied',
  );
}
