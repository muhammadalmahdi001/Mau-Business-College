// Known-answer tests for B8-085..B8-098 (security, privacy, integrity).
import fs from 'node:fs';
import crypto from 'node:crypto';
import { mkClass, ended, HOUR, DAY } from '../lib/mk8.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1, st2 } = W;
  const uid = e => ctx.identity.ensure(e).id;
  const T = n => ctx.db.t(n);
  const A = (p, tok = adm.token) => call(tok, 'GET', p);
  const now = Date.now();
  const xff = ip => ({ headers: { 'x-forwarded-for': ip } });
  process.env.LC_TRUST_PROXY = '1';
  // B8-085
  const tk = ctx.b8.tokenTrack;
  ok(
    tk('jA', 'u1', '1.1.1.1', now) === false &&
      tk('jA', 'u1', '2.2.2.2', now + 5 * 60000) === true &&
      tk('jA', 'u1', '3.3.3.3', now + 6 * 60000) === false,
    'B8-085 second IP within 10 min flags once',
  );
  ok(
    tk('jB', 'u1', '1.1.1.1', now) === false && tk('jB', 'u1', '2.2.2.2', now + 11 * 60000) === false,
    'B8-085 IP change after 11 min not flagged',
  );
  const jti = ctx.auth.verify(st2.token).jti;
  await call(st2.token, 'GET', '/api/v1/auth/me', undefined, xff('10.9.0.1'));
  await call(st2.token, 'GET', '/api/v1/auth/me', undefined, xff('10.9.0.2'));
  let r = (await A('/api/v1/b8/secure/token-ips')).j;
  ok(
    T('b8_token_flags')
      .find(f => f.jti === jti)
      ?.ips.includes('10.9.0.1') &&
      T('b8_token_flags')
        .find(f => f.jti === jti)
        ?.ips.includes('10.9.0.2') &&
      r.rows.some(x => x.ips.includes('10.9.0.2')),
    'B8-085 real requests from two forwarded IPs flagged',
  );
  ok((await A('/api/v1/b8/secure/token-ips', st1.token)).s === 403, 'B8-085 admin only');
  // B8-086
  for (const ip of ['10.8.0.1', '10.8.0.2', '10.8.0.3', '10.8.0.4'])
    await call(null, 'POST', '/api/v1/auth/login', { externalId: 'ST025', password: 'demo123' }, xff(ip));
  r = (await A('/api/v1/b8/secure/login-ip-churn?max=3')).j;
  const ch = r.rows.find(x => x.user === ctx.kit.userName(uid('ST025')));
  ok(ch && ch.ips === 4 && ch.logins === 4, 'B8-086 4 addresses over the limit of 3');
  ok(
    !(await A('/api/v1/b8/secure/login-ip-churn?max=4')).j.rows.some(
      x => x.user === ctx.kit.userName(uid('ST025')),
    ),
    'B8-086 limit 4 not exceeded',
  );
  // B8-087
  r = await A('/api/v1/b8/secure/default-credentials');
  const adr = r.j.rows.find(x => x.externalId === 'ADM001');
  ok(
    r.s === 200 &&
      adr &&
      adr.role === 'admin' &&
      adr.matched === '#1' &&
      !JSON.stringify(r.j).includes('demo123'),
    'B8-087 ADM001 on weak #1, password never shown',
  );
  ok(
    T('b3_alerts').count(a => a.kind === 'secure.default_credentials') >= 1,
    'B8-087 alert for privileged accounts',
  );
  ok((await A('/api/v1/b8/secure/default-credentials', tr.token)).s === 403, 'B8-087 admin only');
  // B8-088
  const lo = ctx.b8.lockout,
    T0 = 1e12;
  for (let i = 1; i <= 12; i++) {
    lo.fail('ladder', T0 + i);
    if ([2, 3, 5, 8, 12].includes(i)) {
      const want = { 2: 0, 3: 60, 5: 300, 8: 900, 12: 3600 }[i];
      ok(
        Math.abs(lo.check('ladder', T0 + i).secondsLeft - want) <= 1,
        `B8-088 ladder after ${i} failures = ${want}s`,
      );
    }
  }
  ok(
    lo.check('ladder', T0 + 3600005).locked === true && lo.check('ladder', T0 + 3600020).locked === false,
    'B8-088 60-min lock holds until expiry',
  );
  lo.reset('ladder');
  lo.fail('ladder', T0);
  lo.fail('ladder', T0 + 4000000);
  ok(lo.check('ladder', T0 + 4000001).failures === 1, 'B8-088 failures older than 1 h are forgotten');
  const bad = () => call(null, 'POST', '/api/v1/auth/login', { externalId: 'ST029', password: 'wrong' });
  for (let i = 0; i < 3; i++) ok((await bad()).s === 401, 'B8-088 wrong password 401');
  const lk = await call(null, 'POST', '/api/v1/auth/login', { externalId: 'ST029', password: 'demo123' });
  ok(lk.s === 423, 'B8-088 right password refused during lock ' + lk.s);
  ok(
    (await A('/api/v1/b8/secure/lockouts')).j.rows.some(
      x => x.externalId === 'st029' && x.failures === 3 && x.secondsLeft > 0,
    ),
    'B8-088 admin sees the lock',
  );
  ok(
    (await call(adm.token, 'POST', '/api/v1/b8/secure/lockouts/unlock', { externalId: 'ST029' })).s === 200 &&
      (await call(null, 'POST', '/api/v1/auth/login', { externalId: 'ST029', password: 'demo123' })).s ===
        200,
    'B8-088 unlock lets the right password in',
  );
  ok(
    (await call(adm.token, 'POST', '/api/v1/b8/secure/lockouts/unlock', { externalId: 'ST029' })).s === 404,
    'B8-088 unlock of unlocked 404',
  );
  // B8-089
  const adm2u = T('users').insert({
    externalId: 'ADM9B8',
    name: 'Second Admin',
    role: 'admin',
    active: true,
  });
  const adm2 = { token: ctx.auth.issue(adm2u) };
  const P = '/api/v1/b8/secure/privilege-diff';
  ok(/No approved baseline/.test((await A(P)).j.summary), 'B8-089 no baseline yet');
  ok((await call(adm.token, 'POST', P + '/approve', {})).s === 409, 'B8-089 nothing to approve');
  await call(adm.token, 'POST', P + '/propose', {});
  ok((await call(adm.token, 'POST', P + '/approve', {})).s === 403, 'B8-089 proposer cannot approve');
  ok((await call(adm2.token, 'POST', P + '/approve', {})).s === 200, 'B8-089 second admin approves');
  ok((await A(P)).j.rows.length === 0, 'B8-089 no change right after approval');
  const s10 = uid('ST010');
  T('users').update(s10, { role: 'trainer' });
  const nt = T('users').insert({ externalId: 'TR9B8', name: 'New Trainer', role: 'trainer', active: true });
  r = (await A(P)).j.rows;
  ok(
    r[0].change === 'elevation' &&
      r[0].severity === 'high' &&
      r[0].from === 'student' &&
      r[0].to === 'trainer' &&
      r.some(x => x.change === 'new account' && x.severity === 'review' && x.userId === nt.id),
    'B8-089 elevation (high) first, new trainer flagged for review',
  );
  T('users').update(s10, { role: 'student' });
  T('users').remove(nt.id);
  // B8-090
  const old = T('users').insert({ externalId: 'ADM9IDLE', name: 'Idle Admin', role: 'admin', active: true });
  T('users').update(old.id, { createdAt: now - 90 * DAY });
  ctx.audit.append({ type: 'auth.login', actorId: adm2u.id, actorRole: 'admin', payload: {} });
  r = (await A('/api/v1/b8/secure/inactive-admins?days=60')).j.rows;
  ok(
    r.some(x => x.userId === old.id && x.idleDays >= 90) && !r.some(x => x.userId === adm2u.id),
    'B8-090 idle admin listed, recently signed-in admin not',
  );
  const I = '/api/v1/b8/secure/inactive-admins/deactivate';
  ok(
    (await call(adm.token, 'POST', I, { userId: uid('ADM001') })).s === 409 &&
      (await call(adm.token, 'POST', I, { userId: uid('ST001') })).s === 404 &&
      (await call(tr.token, 'POST', I, { userId: old.id })).s === 403,
    'B8-090 not self, not a student, admin only',
  );
  ok(
    (await call(adm.token, 'POST', I, { userId: old.id })).s === 200 &&
      T('users').get(old.id).active === false &&
      ctx.audit.read().some(e => e.type === 'b8.inactive_admin_deactivated' && e.targetId === old.id),
    'B8-090 deactivated and ledgered',
  );
  T('users').remove(old.id);
  T('users').remove(adm2u.id);
  // B8-091
  const { kinds } = await import('../../src/services/b8/217-secure/b8-091-secret-in-chat-scanner.js');
  ok(
    kinds('key AKIAIOSFODNN7EXAMPLE').join() === 'cloud key' &&
      kinds('my password: hunter22abc').join() === 'password or secret' &&
      kinds('card 4111 1111 1111 1111').join() === 'card number' &&
      kinds('card 4111 1111 1111 1112').length === 0 &&
      kinds('call 0712345678 about the password policy').length === 0 &&
      kinds('-----BEGIN RSA PRIVATE KEY-----').join() === 'private key',
    'B8-091 detectors and false-positive guards',
  );
  const live = (await import('../lib/mk8.js')).mkLive(ctx, { title: 'Secret live' });
  const ch1 = T('chat').insert({
    sessionId: live.s.id,
    userId: uid('ST001'),
    name: 'x',
    role: 'student',
    text: 'my password: hunter22abc',
    kind: 'msg',
    ts: Date.now(),
  });
  T('chat').insert({
    sessionId: live.s.id,
    userId: uid('ST001'),
    name: 'x',
    role: 'student',
    text: 'hello all',
    kind: 'msg',
    ts: Date.now(),
  });
  await ctx.kit.automations.get('secret-in-chat-scanner').run(true);
  const fl = T('b8_chat_secrets').where(f => f.sessionId === live.s.id);
  ok(
    fl.length === 1 && fl[0].kind === 'password or secret' && !JSON.stringify(fl[0]).includes('hunter'),
    'B8-091 one flag, no secret stored',
  );
  ok(T('notifications').count(n => n.dedupeKey === 'b8secret:' + ch1.id) === 1, 'B8-091 lead notified once');
  await ctx.kit.automations.get('secret-in-chat-scanner').run(true);
  ok(
    T('b8_chat_secrets').count(f => f.sessionId === live.s.id) === 1 &&
      T('notifications').count(n => n.dedupeKey === 'b8secret:' + ch1.id) === 1,
    'B8-091 idempotent',
  );
  // B8-092
  for (let i = 0; i < 6; i++)
    T('rec_views').insert({ recordingId: 'r', userId: uid('ST001'), download: true, ts: now });
  for (let i = 0; i < 3; i++)
    T('rec_views').insert({ recordingId: 'r', userId: uid('ST002'), download: true, ts: now });
  T('rec_views').insert({ recordingId: 'r', userId: uid('ST003'), download: false, ts: now });
  r = (await A('/api/v1/b8/secure/download-bursts?min=5')).j.rows;
  ok(r.length === 1 && r[0].downloads === 6 && /:00$/.test(r[0].hour), 'B8-092 only the 6-download hour');
  ok(
    (await A('/api/v1/b8/secure/download-bursts?min=3')).j.rows.length === 2,
    'B8-092 lower threshold adds the 3-download account',
  );
  // B8-093
  T('consents').insert({
    sessionId: 'x',
    userId: uid('ST004'),
    noticeVersion: '2025.9',
    kind: 'acknowledgement',
    ts: now - 5 * DAY,
  });
  T('consents').insert({
    sessionId: 'x',
    userId: uid('ST005'),
    noticeVersion: ctx.cfg.policyVersion,
    kind: 'acknowledgement',
    ts: now - DAY,
  });
  r = (await A('/api/v1/b8/secure/consent-refresh')).j.rows;
  ok(
    r.filter(x => x.version === '2025.9').length === 1 &&
      !r.some(x => x.student === ctx.kit.userName(uid('ST005'))),
    'B8-093 outdated acknowledgement listed, current not',
  );
  T('consents').insert({
    sessionId: 'y',
    userId: uid('ST004'),
    noticeVersion: ctx.cfg.policyVersion,
    kind: 'acknowledgement',
    ts: now,
  });
  ok(
    !(await A('/api/v1/b8/secure/consent-refresh')).j.rows.some(x => x.version === '2025.9'),
    'B8-093 newest acknowledgement wins',
  );
  // B8-094 + B8-095
  const sess = ended(ctx, mkClass(ctx, { title: 'Files class' }), now - DAY);
  const sha = b => crypto.createHash('sha256').update(b.toString('latin1')).digest('hex');
  const mkMat = (title, ext, bytes, hashOf = bytes, write = true) => {
    const m = T('materials').insert({
      sessionId: sess.id,
      title,
      status: 'published',
      audience: 'all',
      versions: [{ v: 1, name: title, ext, size: bytes.length, sha256: sha(hashOf) }],
      currentVersion: 1,
    });
    if (write) {
      fs.mkdirSync(ctx.matDir(m.id, 1).replace(/[^/]+$/, ''), { recursive: true });
      fs.writeFileSync(ctx.matDir(m.id, 1), bytes);
    }
    return m;
  };
  const mOk = mkMat('F-ok.pdf', 'pdf', Buffer.from('%PDF-1.4 body')),
    mBad = mkMat('F-bad.png', 'png', Buffer.from('not a png')),
    mDocx = mkMat('F-doc.docx', 'docx', Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from('zz')])),
    mTxt = mkMat('F-note.txt', 'txt', Buffer.from('hello')),
    mGone = mkMat('F-gone.pdf', 'pdf', Buffer.from('%PDF-x'), Buffer.from('%PDF-x'), false),
    mChg = mkMat('F-chg.pdf', 'pdf', Buffer.from('%PDF-new'), Buffer.from('%PDF-orig'));
  r = (await A('/api/v1/b8/secure/material-types')).j;
  const byT = n => r.rows.find(x => x.title === n);
  ok(
    byT('F-bad.png')?.result === 'mismatch' &&
      byT('F-gone.pdf')?.result === 'missing' &&
      !byT('F-ok.pdf') &&
      !byT('F-doc.docx') &&
      !byT('F-note.txt') &&
      r.unchecked >= 1 &&
      r.ok >= 3,
    'B8-094 mismatch and missing reported, ok/unchecked not',
  );
  r = (await A('/api/v1/b8/secure/hash-reverify')).j;
  const byH = n => r.rows.find(x => x.name === n + ' v1');
  ok(
    byH('F-chg.pdf')?.result === 'changed' &&
      byH('F-gone.pdf')?.result === 'missing' &&
      !byH('F-ok.pdf') &&
      r.checked >= 6,
    'B8-095 changed and missing files found, intact ones silent',
  );
  ok((await A('/api/v1/b8/secure/hash-reverify', tr.token)).s === 403, 'B8-095 admin only');
  // B8-096
  const H = 3600000;
  for (let i = 0; i < 60; i++) ctx.audit.append({ type: 'b8.test_burst', actorId: 'system', payload: { i } });
  const after = (Math.floor(Date.now() / H) + 1) * H + 1000;
  r = (await A('/api/v1/b8/secure/ledger-growth?asOf=' + after)).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].events >= 60 &&
      /b8\.test_burst ×6\d|b8\.test_burst ×\d{2,}/.test(r.rows[0].top),
    'B8-096 burst hour flagged with its top type',
  );
  r = (await A('/api/v1/b8/secure/ledger-growth?asOf=' + (Date.now() + 30 * H))).j;
  ok(r.rows.length === 0 && r.hourEvents === 0, 'B8-096 quiet hour not flagged');
  // B8-097
  const ps = [];
  for (let i = 0; i < 6; i++)
    ps.push(ended(ctx, mkClass(ctx, { title: 'Probe ' + i }), now - (10 + i) * DAY));
  for (const s of ps) {
    const q = await call(st1.token, 'GET', `/api/v1/sessions/${s.id}/b7/evidence.zip`);
    ok(q.s === 403, 'B8-097 refusal ' + q.s + JSON.stringify(q.j));
  }
  r = (await A('/api/v1/b8/secure/session-probing')).j;
  ok(
    r.rows.some(x => x.user === ctx.kit.userName(uid('ST001')) && x.sessions >= 6),
    'B8-097 6 different sessions flagged',
  );
  ok(
    !(await A('/api/v1/b8/secure/session-probing?distinct=50')).j.rows.length,
    'B8-097 higher threshold clears',
  );
  // B8-098
  const who = uid('TR002');
  for (let i = 0; i < 3; i++)
    ctx.audit.append({
      type: 'report.exported',
      actorId: who,
      actorRole: 'trainer',
      payload: { report: 'zz.csv' },
    });
  for (let i = 0; i < 2; i++)
    ctx.audit.append({ type: 'recording.downloaded', actorId: who, actorRole: 'trainer', payload: {} });
  r = (await A('/api/v1/b8/secure/data-exports?days=1')).j.rows;
  ok(
    r.find(x => x.kind === 'report:zz.csv' && x.user === ctx.kit.userName(who))?.count === 3 &&
      r.find(x => x.kind === 'recording.downloaded' && x.user === ctx.kit.userName(who))?.count === 2 &&
      r[0].count >= r[r.length - 1].count,
    'B8-098 counts per account and kind, sorted',
  );
  ok((await A('/api/v1/b8/secure/data-exports', tr.token)).s === 403, 'B8-098 admin only');
  delete process.env.LC_TRUST_PROXY;
}
