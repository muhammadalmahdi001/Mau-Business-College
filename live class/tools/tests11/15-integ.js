// Tests for B11-048..053 (portal integration) against the stand-in portal.
import http from 'node:http';
import { startMockPortal } from '../mock-portal.js';
import { runContract } from '../../src/services/b11/515-integ/b11-048-portal-contract-suite.js';
import { eligibility } from '../../src/services/b11/515-integ/b11-051-enrolment-eligibility.js';
import { reconcile } from '../../src/services/b11/515-integ/b11-052-trainer-assignment-check.js';
import { sign, verify } from '../../src/services/b11/515-integ/b11-053-portal-event-signing.js';
import { signBody, changeOf } from '../../src/services/b11/515-integ/b11-050-timetable-writeback.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1, tr } = W;
  const mock = await startMockPortal({ key: 'k-test' });
  // contract suite
  let out = await runContract({
    url: mock.url,
    key: 'k-test',
    probe: { externalId: 'MS001', password: 'demo123' },
  });
  ok(
    out.failed === 0 && out.passed >= 12,
    `B11-048 the suite passes against the stand-in portal (${out.passed} passed, ${out.failed} failed)`,
  );
  out = await runContract({ url: mock.url, key: 'wrong-key' });
  ok(
    out.failed >= 1 && out.rows.find(r => r.name.includes('right key')).ok === false,
    'B11-048 a wrong key is caught',
  );
  const bad = http.createServer((q, s) => {
    s.writeHead(200, { 'content-type': 'application/json' });
    s.end(
      JSON.stringify({
        users: [{ externalId: 'X', name: 'X', role: 'wizard', pw: 'leak' }],
        cohorts: { A: { members: ['nobody'] } },
        trainerAssignments: [],
        timetable: [{ ref: null }],
      }),
    );
  });
  await new Promise(r => bad.listen(0, '127.0.0.1', r));
  out = await runContract({ url: 'http://127.0.0.1:' + bad.address().port, key: 'k' });
  ok(
    out.rows.some(r => r.name.includes('no password') && !r.ok) &&
      out.rows.some(r => r.name.includes('role') && !r.ok) &&
      out.rows.some(r => r.name.includes('cohort members') && !r.ok) &&
      out.rows.some(r => r.name.includes('rejects') && !r.ok),
    'B11-048 a faulty portal fails the right checks (password leak, unknown role, dangling member, no key check)',
  );
  bad.close();
  process.env.LC_PORTAL_URL = mock.url;
  process.env.LC_PORTAL_KEY = 'k-test';
  let r = await call(adm.token, 'POST', '/api/v1/b11/portal/contract-suite', {});
  ok(
    r.s === 200 && r.j.result.failed === 0,
    'B11-048 the route runs the suite against the configured portal',
  );
  r = await call(st1.token, 'POST', '/api/v1/b11/portal/contract-suite', {});
  ok(r.s === 403, 'B11-048 only administrators run it');
  r = await call(adm.token, 'POST', '/api/v1/b11/portal/live-verify', {
    probeId: 'MS001',
    probePassword: 'demo123',
  });
  ok(
    r.s === 200 &&
      r.j.result.rows.some(x => x.name.startsWith('contract:') && x.ok) &&
      r.j.result.rows.some(x => x.name.includes('no local role differs')),
    'B11-049 the go-live verifier runs the contract, sign-in and role mapping',
  );
  // write-back
  const sess = ctx.db.t('sessions').find(s => s.timetableRef) || ctx.db.t('sessions').all()[0];
  const e1 = ctx.b11.timetableEnqueue('rescheduled', {
    ...sess,
    timetableRef: sess.timetableRef || 'TT-1001',
  });
  ok(!!e1, 'B11-050 a change is queued when a portal is configured');
  let pump = await ctx.b11.timetablePump();
  ok(pump.sent === 1 && mock.state.updates.length === 1, 'B11-050 the change is delivered to the portal');
  const u = mock.state.updates[0];
  ok(
    u.headers.sig === signBody('k-test', u.headers.ts, u.body) &&
      JSON.parse(u.body).type === 'rescheduled' &&
      Math.abs(Date.now() - +u.headers.ts) < 10000,
    'B11-050 the delivered request carries a valid timestamped signature',
  );
  mock.state.failUpdate = true;
  ctx.b11.timetableEnqueue('cancelled', { ...sess, timetableRef: 'TT-1001' });
  pump = await ctx.b11.timetablePump();
  const row = ctx.db
    .t('b11_timetable_out')
    .all()
    .find(x => x.change.type === 'cancelled');
  ok(
    pump.sent === 0 && row.state === 'retry' && row.attempts === 1 && row.nextAt > Date.now(),
    'B11-050 a portal outage leaves the change queued with a later retry',
  );
  mock.state.failUpdate = false;
  ctx.db.t('b11_timetable_out').update(row.id, { nextAt: Date.now() - 1 });
  pump = await ctx.b11.timetablePump();
  ok(
    pump.sent === 1 && ctx.db.t('b11_timetable_out').get(row.id).state === 'delivered',
    'B11-050 the retry delivers once the portal is back',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/portal/timetable-writeback');
  ok(r.j.result.byState.delivered === 2, 'B11-050 the queue status is visible');
  const rc = ctx.b11.timetableRecheck();
  ok(typeof rc.flipped === 'number', 'B11-050 the re-check of official sessions runs');
  // eligibility
  ok(
    eligibility({}, 'C', { enrolled: true }).eligible &&
      !eligibility({}, 'C', { enrolled: false }).eligible &&
      eligibility({}, 'C', { enrolled: true, holds: [{ type: 'fees', message: 'Fees outstanding' }] })
        .reasons[0].message === 'Fees outstanding' &&
      eligibility({}, 'C', { enrolled: true, holds: [{ type: 'fees', until: 1 }] }).eligible &&
      !eligibility({}, 'C', { enrolled: true, windowEnd: 5, now: 10 }).eligible &&
      !eligibility({}, 'C', { enrolled: true, active: false }).eligible,
    'B11-051 eligibility rules: inactive, not enrolled, hold, expired hold, window',
  );
  const cl = ctx.db.t('classes').get(W.live.session.classId);
  r = await call(adm.token, 'GET', '/api/v1/b11/portal/eligibility?cohortId=C2026-ICT');
  ok(r.s === 200 && Array.isArray(r.j.result.rows), 'B11-051 administrators list ineligible students');
  r = await call(adm.token, 'GET', '/api/v1/b11/portal/eligibility?cohortId=nope');
  ok(r.s === 400, 'B11-051 an unknown cohort is refused');
  void cl;
  // assignments
  const rows = reconcile(
    [{ id: 1, title: 'A', cohortId: 'C', leadExt: 'TR001', coExt: ['TR009'] }],
    e => e === 'TR001',
  );
  ok(
    rows.length === 1 && rows[0].trainer === 'TR009' && rows[0].role === 'co',
    'B11-052 an unassigned co-trainer is listed',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/portal/assignment-check');
  ok(r.s === 200 && Array.isArray(r.j.result.rows), 'B11-052 the check runs over upcoming classes');
  // event signing
  const body = '{"a":1}',
    ts = String(Date.now());
  const sig = sign('k', ts, body);
  ok(
    verify({ key: 'k', ts, body, signature: sig }).ok &&
      !verify({ key: 'k', ts, body: body + ' ', signature: sig }).ok &&
      verify({
        key: 'k',
        ts: String(Date.now() - 600000),
        body,
        signature: sign('k', String(Date.now() - 600000), body),
      }).why === 'stale' &&
      verify({ key: 'x', ts, body, signature: sig }).why === 'bad_signature',
    'B11-053 signature verifier: good, tampered, replayed (stale) and wrong key',
  );
  r = await call(adm.token, 'POST', '/api/v1/b11/portal/events/verify', {
    ts,
    body,
    signature: sign(ctx.integrationKey, ts, body),
  });
  ok(r.j.result.ok === true, 'B11-053 the verifier route accepts a correctly signed event');
  r = await call(adm.token, 'POST', '/api/v1/b11/portal/events/ping', {});
  ok(r.s === 400 && r.j.error === 'no_webhook', 'B11-053 the test ping needs a webhook');
  let got = null;
  const hook = http.createServer((q, s) => {
    let b = '';
    q.on('data', d => (b += d));
    q.on('end', () => {
      got = { h: q.headers, b };
      s.writeHead(200);
      s.end('{}');
    });
  });
  await new Promise(x => hook.listen(0, '127.0.0.1', x));
  process.env.LC_PORTAL_WEBHOOK = `http://127.0.0.1:${hook.address().port}/`;
  r = await call(adm.token, 'POST', '/api/v1/b11/portal/events/ping', {});
  ok(
    r.j.result.delivered === true &&
      verify({
        key: ctx.integrationKey,
        ts: got.h['x-timestamp'],
        body: got.b,
        signature: got.h['x-signature'],
      }).ok,
    'B11-053 the ping reaches the webhook with a timestamped signature that verifies',
  );
  ctx.db.t('b7_portal_events').insert?.call;
  delete process.env.LC_PORTAL_WEBHOOK;
  hook.close();
  delete process.env.LC_PORTAL_URL;
  delete process.env.LC_PORTAL_KEY;
  await mock.close();
  void tr;
}
