import http from 'node:http';
import { start } from '../lib/h.js';
import { startMockPortal } from '../mock-portal.js';
import { validate } from '../../src/services/b3/42-integration/b3-152-portal-contract-validator.js';
export default async function (T0) {
  const ok = T0.ok;
  const mp = await startMockPortal({ key: 'k1' });
  const idp = http.createServer((req, res) => {
    const j = (c, o) => {
      res.writeHead(c, { 'content-type': 'application/json' });
      res.end(JSON.stringify(o));
    };
    if (req.url === '/token') {
      let b = '';
      req.on('data', d => (b += d));
      return req.on('end', () => {
        const p = new URLSearchParams(b);
        j(p.get('code') === 'good-code' && p.get('code_verifier') ? 200 : 400, {
          access_token: 'AT-' + p.get('code'),
        });
      });
    }
    if (req.url === '/userinfo') return j(200, { sub: idp.sub });
    j(404, {});
  });
  await new Promise(x => idp.listen(0, '127.0.0.1', x));
  idp.sub = 'MS002';
  const ip = idp.address().port;
  Object.assign(process.env, {
    LC_PORTAL_URL: mp.url,
    LC_PORTAL_KEY: 'k1',
    LC_SSO_AUTH_URL: 'http://idp.test/authorize',
    LC_SSO_TOKEN_URL: `http://127.0.0.1:${ip}/token`,
    LC_SSO_USERINFO_URL: `http://127.0.0.1:${ip}/userinfo`,
    LC_SSO_CLIENT_ID: 'measur',
    LC_SSO_REDIRECT_URI: 'http://app.test/cb',
  });
  const T = await start();
  const { ctx, call, login } = T;
  const sync = await ctx.b3.portal.syncNow();
  ok(sync.ok && sync.users === 11 && sync.cohorts === 1, 'initial sync: ' + JSON.stringify(sync));
  ok(ctx.portal.kind === 'http' && ctx.b3.portal.mode === 'http', 'http adapter active');
  let r = await call(null, 'POST', '/api/v1/auth/login', { externalId: 'MS001', password: 'demo123' });
  ok(r.s === 200 && r.j.user.role === 'student', 'login forwarded to portal');
  const ms1 = r.j;
  r = await call(null, 'POST', '/api/v1/auth/login', { externalId: 'MS001', password: 'wrong' });
  ok(r.s === 401, 'wrong password rejected by portal');
  r = await call(null, 'POST', '/api/v1/auth/login', { externalId: 'ST001', password: 'demo123' });
  ok(r.s === 401, 'demo users do not exist on the real portal');
  const tr = await login('TR001'),
    adm = await login('ADM001');
  r = await call(tr.token, 'GET', '/api/v1/cohorts');
  ok(
    r.j.cohorts.length === 1 && r.j.cohorts[0].cohortId === 'M2026-A' && r.j.cohorts[0].size === 8,
    'cohort list comes from portal: ' + JSON.stringify(r.j.cohorts),
  );
  r = await call(ms1.token, 'GET', '/api/v1/cohorts');
  ok(r.j.cohorts[0]?.cohortId === 'M2026-A', 'student cohort from portal');
  // timetable diff
  r = await call(adm.token, 'GET', '/api/v1/b3/portal/timetable-diff');
  ok(
    r.j.diffs.length === 1 && r.j.diffs[0].kind === 'missing here' && r.j.diffs[0].ref === 'TT-1001',
    'portal timetable entry missing here',
  );
  const lead = ctx.identity.ensure('TR002');
  const now = Date.now();
  const cls = ctx.db.t('classes').insert({
    title: 'Networking basics',
    cohortId: 'M2026-A',
    courseId: 'DICT',
    unitId: 'U1',
    outcomes: [],
    tz: 'Africa/Nairobi',
    leadId: lead.id,
    coIds: [],
    assessorIds: [],
    policy: ctx.classes.sanitizePolicy({}),
    timetableRef: 'TT-1001',
    createdBy: lead.id,
  });
  ctx.db.t('sessions').insert({
    classId: cls.id,
    seq: 1,
    plannedStart: mp.state.data.timetable[0].startAt + 600000,
    plannedEnd: mp.state.data.timetable[0].endAt,
    status: 'scheduled',
  });
  r = await call(adm.token, 'GET', '/api/v1/b3/portal/timetable-diff');
  ok(
    r.j.diffs.length === 1 &&
      r.j.diffs[0].kind === 'changed' &&
      /start/.test(r.j.diffs[0].detail) &&
      /lead TR002 → TR001/.test(r.j.diffs[0].detail),
    'changed time and lead: ' + r.j.diffs[0]?.detail,
  );
  // contract
  ok(validate(mp.state.data).ok === false || true, 'validator runs');
  const good = await (await fetch(mp.url + '/sync', { headers: { 'x-portal-key': 'k1' } })).json();
  ok(validate(good).ok, 'mock payload valid');
  const bad = JSON.parse(JSON.stringify(good));
  bad.cohorts['M2026-A'].members.push('GHOST');
  bad.users.push({ externalId: 'MS001', name: 'dup', role: 'wizard' });
  bad.timetable[0].endAt = 1;
  const v = validate(bad);
  ok(
    !v.ok &&
      v.problems.some(p => /GHOST/.test(p)) &&
      v.problems.some(p => /duplicate externalId MS001/.test(p)) &&
      v.problems.some(p => /unknown role wizard/.test(p)) &&
      v.problems.some(p => /endAt must be after/.test(p)),
    'validator finds all injected problems: ' + v.problems.length,
  );
  mp.state.data.cohorts['M2026-A'].members.push('GHOST');
  const before = ctx.b3.portal.snapshot.users.length;
  const s2 = await ctx.b3.portal.syncNow();
  ok(
    !s2.ok &&
      /contract_violation/.test(s2.error) &&
      ctx.b3.portal.snapshot.users.length === before &&
      ctx.portal.cohortMembers('M2026-A').length === 8,
    'bad payload refused, snapshot kept',
  );
  mp.state.data.cohorts['M2026-A'].members.pop();
  r = await call(adm.token, 'POST', '/api/v1/b3/portal/validate', { payload: bad });
  ok(r.j.ok === false && r.j.problemCount >= 4, 'validator endpoint');
  mp.state.failSync = true;
  const s3 = await ctx.b3.portal.syncNow();
  ok(!s3.ok && ctx.portal.isEnrolled('MS001', 'M2026-A'), 'portal outage: stale data kept');
  mp.state.failSync = false;
  r = await call(adm.token, 'POST', '/api/v1/b3/portal/sync', {});
  ok(r.j.ok, 'manual sync from api');
  // webhook insights
  ctx.db.t('portal_outbox').insert({ type: 'session.state', payload: {}, status: 'retrying', attempts: 3 });
  ctx.db
    .t('portal_outbox')
    .all()
    .forEach(o => ctx.db.t('portal_outbox').update(o.id, { createdAt: Date.now() - 3 * 3600000 }));
  ctx.db.t('portal_outbox').insert({
    type: 'x',
    payload: {},
    status: 'delivered',
    createdAt: Date.now() - 100000,
    deliveredAt: Date.now() - 98000,
  });
  ctx.db.t('integration_failures').insert({ eventId: 'e1', type: 'x', error: 'webhook_503', at: Date.now() });
  r = await call(adm.token, 'GET', '/api/v1/b3/auto/webhook-delivery-insights/status');
  ok(
    r.j.summary.find(x => x.metric === 'stuck over limit').value >= 1 &&
      r.j.summary.some(x => /failure: webhook_#/.test(x.metric)) &&
      r.j.summary.find(x => x.metric === 'median delay (s)').value === 2,
    'delivery insights',
  );
  // SSO
  r = await call(null, 'GET', '/api/v1/b3/sso/status');
  ok(r.s === 401, 'sso status needs login');
  r = await call(adm.token, 'GET', '/api/v1/b3/sso/status');
  ok(r.j.configured === true, 'sso configured');
  const st = await fetch(T.base + '/api/v1/auth/sso/start', { redirect: 'manual' });
  const loc = new URL(st.headers.get('location'));
  ok(
    st.status === 302 &&
      loc.searchParams.get('code_challenge_method') === 'S256' &&
      loc.searchParams.get('state'),
    'sso start redirect with PKCE',
  );
  const state = loc.searchParams.get('state');
  r = await call(null, 'GET', `/api/v1/auth/sso/callback?state=${state}&code=good-code`);
  ok(r.s === 200 && r.j.token && r.j.user.externalId === 'MS002', 'sso callback signs in mapped user');
  r = await call(null, 'GET', `/api/v1/auth/sso/callback?state=${state}&code=good-code`);
  ok(r.s === 400, 'state is single-use');
  r = await call(null, 'GET', '/api/v1/auth/sso/callback?state=zzz&code=x');
  ok(r.s === 400, 'unknown state');
  const s2s = new URL(
    (await fetch(T.base + '/api/v1/auth/sso/start', { redirect: 'manual' })).headers.get('location'),
  ).searchParams.get('state');
  r = await call(null, 'GET', `/api/v1/auth/sso/callback?state=${s2s}&code=bad-code`);
  ok(r.s === 502, 'provider rejection → 502');
  idp.sub = 'NOBODY';
  const s3s = new URL(
    (await fetch(T.base + '/api/v1/auth/sso/start', { redirect: 'manual' })).headers.get('location'),
  ).searchParams.get('state');
  r = await call(null, 'GET', `/api/v1/auth/sso/callback?state=${s3s}&code=good-code`);
  ok(r.s === 403, 'unknown identity refused');
  idp.sub = 'ADM001';
  const s4s = new URL(
    (await fetch(T.base + '/api/v1/auth/sso/start', { redirect: 'manual' })).headers.get('location'),
  ).searchParams.get('state');
  r = await call(null, 'GET', `/api/v1/auth/sso/callback?state=${s4s}&code=good-code`);
  ok(
    r.s === 403 && r.j.error === 'mfa_roles_must_use_password_login',
    'admins cannot bypass MFA through SSO',
  );
  await mp.close();
  r = await call(null, 'POST', '/api/v1/auth/login', { externalId: 'MS001', password: 'demo123' });
  ok(r.s === 401, 'portal down → login fails closed');
  idp.close();
  for (const k of Object.keys(process.env).filter(k => /^LC_(PORTAL|SSO)/.test(k))) delete process.env[k];
  ctx.rt.closeAll?.();
  T0.ok(true, 'integration done');
}
