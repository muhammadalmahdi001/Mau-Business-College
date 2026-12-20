// LC-591 unit tests of critical business rules: authentication, role gates, enrolment, recording notice, attendance precedence, class clashes, replay protection, policy limits.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { withServer, drillLive, tokenFor } from './_h.js';
test('tokens: a tampered, truncated or foreign-signed token is refused; a valid one is accepted', () =>
  withServer(async (ctx, api) => {
    const tok = tokenFor(ctx, 'ST001');
    assert.equal((await api(tok, 'GET', '/api/v1/dashboard/student')).s, 200);
    const [b, s] = tok.split('.');
    const flipped = b + '.' + s.slice(0, -2) + (s.endsWith('A') ? 'BB' : 'AA');
    assert.equal((await api(flipped, 'GET', '/api/v1/dashboard/student')).s, 401);
    assert.equal((await api(b, 'GET', '/api/v1/dashboard/student')).s, 401);
    const body = JSON.parse(Buffer.from(b, 'base64url'));
    const forged = Buffer.from(JSON.stringify({ ...body, role: 'admin' })).toString('base64url') + '.' + s;
    assert.equal(
      (await api(forged, 'GET', '/api/v1/b12/tenants')).s,
      401,
      'a payload edited to say admin does not verify',
    );
    const other = crypto.createHmac('sha256', 'wrong-secret').update(b).digest('base64url');
    assert.equal((await api(b + '.' + other, 'GET', '/api/v1/dashboard/student')).s, 401);
  }));
test('tokens: an expired token is refused', () =>
  withServer(async (ctx, api) => {
    const u = ctx.identity.ensure('ST001');
    ctx.cfg.tokenTtlSec = -5;
    const tok = ctx.auth.issue(u);
    ctx.cfg.tokenTtlSec = 3600;
    const r = await api(tok, 'GET', '/api/v1/dashboard/student');
    assert.equal(r.s, 401);
  }));
test('login: a wrong password and an unknown user get the same answer (no account enumeration)', () =>
  withServer(async (ctx, api) => {
    const a = await api(null, 'POST', '/api/v1/auth/login', { externalId: 'ST001', password: 'wrong' });
    const b = await api(null, 'POST', '/api/v1/auth/login', { externalId: 'NOBODY99', password: 'wrong' });
    assert.equal(a.s, 401);
    assert.equal(b.s, 401);
    assert.deepEqual(a.j, b.j);
    const ok = await api(null, 'POST', '/api/v1/auth/login', { externalId: 'ST001', password: 'demo123' });
    assert.equal(ok.s, 200);
    assert.ok(ok.j.token);
  }));
test('role gates: no route that needs staff, teaching, admin or auditor can be used by a student (every such route is tried)', () =>
  withServer(async (ctx, api) => {
    const d = drillLive(ctx, { students: ['ST001'] });
    const sid = d.session.id;
    const st = tokenFor(ctx, 'ST001');
    const bad = [];
    let n = 0;
    for (const rt of ctx.routeTable.filter(
      x =>
        ['staff', 'teaching', 'admin', 'auditor'].includes(x.opts.need) && !x.opts.public && !x.opts.stream,
    )) {
      const p = rt.p.replace(/:sid/g, sid).replace(/:[a-zA-Z]+/g, 'x1');
      const r = await api(st, rt.method, p, rt.method === 'GET' ? undefined : {});
      n++;
      if (r.s < 400 || r.s >= 500) bad.push(`${rt.method} ${rt.p} → ${r.s}`);
    }
    assert.ok(n > 300, 'routes tried: ' + n);
    assert.deepEqual(bad.slice(0, 5), []);
  }));
test('enrolment: a student who is not in the class’s cohort is refused; one who is gets in only after acknowledging the recording notice', () =>
  withServer(async (ctx, api) => {
    const d = drillLive(ctx, { students: [] });
    const sid = d.session.id;
    assert.equal(
      (await api(tokenFor(ctx, 'ST030'), 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true })).s,
      403,
    );
    const noAck = await api(tokenFor(ctx, 'ST001'), 'POST', `/api/v1/sessions/${sid}/join`, {});
    assert.equal(noAck.s, 428);
    assert.equal(ctx.seats.occupied(sid), 1, 'only the lead is seated');
    assert.equal(
      (await api(tokenFor(ctx, 'ST001'), 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true })).s,
      200,
    );
  }));
test('attendance: the official status overrides the technical one and a student never sees another’s record', () =>
  withServer(async (ctx, api) => {
    const d = drillLive(ctx, { students: ['ST001', 'ST002'] });
    const sid = d.session.id;
    const u = ctx.identity.ensure('ST001');
    const a =
      ctx.db.t('attendance').find(x => x.sessionId === sid && x.userId === u.id) ||
      ctx.db.t('attendance').insert({ sessionId: sid, userId: u.id, technicalStatus: 'present' });
    ctx.db
      .t('attendance')
      .update(a.id, { technicalStatus: 'absent', officialStatus: 'excused', state: 'final' });
    assert.equal(ctx.attendanceStatus.effective(ctx.db.t('attendance').get(a.id)), 'excused');
    ctx.db.t('attendance').update(a.id, { officialStatus: null });
    assert.equal(ctx.attendanceStatus.effective(ctx.db.t('attendance').get(a.id)), 'absent');
    const mine = await api(tokenFor(ctx, 'ST002'), 'GET', `/api/v1/sessions/${sid}/attendance`);
    assert.ok(mine.s === 403 || !JSON.stringify(mine.j).includes(u.id));
  }));
test('scheduling: a trainer cannot hold two overlapping classes', () =>
  withServer(async (ctx, api) => {
    const tr = tokenFor(ctx, 'TR001');
    const now = Date.now();
    const mk = (t, off, len, cohortId = 'C2026-ICT') =>
      api(tr, 'POST', '/api/v1/classes', { title: t, cohortId, startAt: now + off, endAt: now + off + len });
    const a = await mk('First', 3600000, 3600000);
    assert.equal(a.s, 201, JSON.stringify(a.j));
    const b = await mk('Clash', 3600000 + 600000, 3600000);
    assert.equal(b.s, 409);
    assert.ok(b.j.conflicts.length >= 1);
    const c = await mk('After', 3 * 3600000, 3600000);
    assert.equal(c.s, 201);
  }));
test('replay protection: a privileged request must carry a fresh timestamp and a request id that has not been used', () =>
  withServer(async (ctx, api) => {
    const tok = tokenFor(ctx, 'TR001');
    const d = drillLive(ctx, { students: [] });
    ctx.kit
      .cfg('disk-space-guard', { warnPct: 15, criticalPct: 5, blockRecordings: true })
      .set({ blockRecordings: false });
    const url = 'http://127.0.0.1:' + ctx.port + `/api/v1/sessions/${d.session.id}/recording/start`;
    const send = h =>
      fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok, ...h },
        body: '{}',
      }).then(async r => ({ s: r.status, j: await r.json().catch(() => ({})) }));
    const n = 'nonce-' + crypto.randomUUID();
    const first = await send({ 'x-nonce': n, 'x-ts': String(Date.now()) });
    assert.ok(first.s === 200 || first.s === 201, JSON.stringify(first));
    const second = await send({ 'x-nonce': n, 'x-ts': String(Date.now()) });
    assert.equal(second.s, 409);
    assert.equal(second.j.error, 'replayed_request');
    const stale = await send({
      'x-nonce': 'n2-' + crypto.randomUUID(),
      'x-ts': String(Date.now() - 3600000),
    });
    assert.equal(stale.s, 400);
    assert.equal((await send({})).s, 400, 'headers missing');
  }));
test('class policy: limits are clamped, and the human limit can never be raised above 21', () =>
  withServer(ctx => {
    const p = ctx.classes.sanitizePolicy({ waitingRoom: 'nonsense', maxStudents: 500, unknownKey: 'x' });
    assert.ok(!('unknownKey' in p), 'unknown keys dropped');
    assert.ok(!(p.maxStudents > 20), 'maxStudents ' + p.maxStudents);
    assert.equal(ctx.cfg.hardLimit, 21);
  }));
test('an ended class refuses new joins', () =>
  withServer(async (ctx, api) => {
    const d = drillLive(ctx, { students: [] });
    ctx.db.t('sessions').update(d.session.id, { status: 'ended', endedAt: Date.now() });
    const r = await api(tokenFor(ctx, 'ST001'), 'POST', `/api/v1/sessions/${d.session.id}/join`, {
      ackRecording: true,
    });
    assert.ok(r.s >= 400 && r.s < 500, String(r.s));
  }));
