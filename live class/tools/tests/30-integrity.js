import { findPii, mask } from '../../src/services/b3/30-integrity/b3-091-pii-chat-scanner.js';
import { assess } from '../../src/services/b3/30-integrity/b3-092-link-safety-guard.js';
import { makeLive } from '../lib/seed.js';
export default async function (T, W) {
  const { ctx, call, ok } = T;
  const { tr, st1, st2, adm, ids, U } = W;
  const live = makeLive(ctx);
  const sid = live.session.id;
  const al = k =>
    ctx.db
      .t('b3_alerts')
      .all()
      .filter(a => a.kind === k);
  // 091 pii
  const f = findPii('call me 0712345678 or a@b.co, card 4111 1111 1111 1111, not card 4111 1111 1111 1112');
  ok(
    f.some(x => x.kind === 'phone') &&
      f.some(x => x.kind === 'email') &&
      f.filter(x => x.kind === 'card').length === 1,
    'pii patterns + Luhn: ' + f.map(x => x.kind).join(','),
  );
  ok(mask('0712345678') === '07******78', 'mask keeps first/last 2');
  ctx.db.t('chat').insert({
    sessionId: sid,
    userId: U('ST001').id,
    name: 'Student 1',
    role: 'student',
    text: 'my number is 0712345678',
    kind: 'msg',
    to: null,
    pinned: false,
    deleted: false,
    ts: Date.now(),
  });
  await ctx.kit.automations.get('pii-chat-scanner').run(true);
  const pa = al('integrity.pii');
  ok(
    pa.length === 1 && !/0712345678/.test(pa[0].text) && /07\*+78/.test(pa[0].text),
    'pii alert raised, masked',
  );
  await ctx.kit.automations.get('pii-chat-scanner').run(true);
  ok(al('integrity.pii').length === 1, 'pii alert not duplicated');
  // 092 links
  ok(
    assess('http://192.168.1.5/login').reasons.length >= 2 &&
      assess('https://bit.ly/x').reasons.some(r => /shortener/.test(r)) &&
      assess('https://xn--pple-43d.com').reasons.some(r => /punycode/.test(r)) &&
      assess('https://googIe.com', ['google.com']).reasons.some(r => /looks like/.test(r)) &&
      assess('https://github.com/a', ['github.com']).ok,
    'link heuristics',
  );
  let r = await call(
    st1.token,
    'GET',
    '/api/v1/b3/links/check?url=' + encodeURIComponent('http://user:pw@evil.example/'),
  );
  ok(r.s === 200 && r.j.reasons.some(x => /credentials/.test(x)), 'student link check');
  // 093 exam mode
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'hi' });
  ok(r.s === 200, 'chat works before exam: ' + r.s + JSON.stringify(r.j));
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b3/exam-mode/on`, {});
  ok(r.s === 403, 'student cannot start exam mode');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/exam-mode/on`, { note: 'Silence' });
  ok(r.s === 200 && r.j.on, 'exam on');
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'hi' });
  ok(r.s === 403, 'student chat blocked in exam: ' + r.s);
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/reactions`, { emoji: '👍' });
  ok(r.s === 403, 'student reaction blocked');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'staff ok' });
  ok(r.s === 200, 'staff chat allowed');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/exam-mode/on`, {});
  ok(r.s === 409, 'double on rejected');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/exam-mode/off`, {});
  ok(r.s === 200 && r.j.chatRestoredTo, 'exam off');
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'hi again' });
  ok(r.s === 200, 'chat restored');
  // 094 focus
  await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b3/focus`, { state: 'hidden' });
  await new Promise(x => setTimeout(x, 30));
  await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b3/focus`, { state: 'visible' });
  await call(st2.token, 'POST', `/api/v1/sessions/${sid}/b3/focus`, { state: 'hidden' });
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b3/focus`);
  ok(
    r.j.students.length === 2 && r.j.students.find(x => x.name === 'Student 1').switches === 1,
    'focus staff view',
  );
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b3/focus`);
  ok(r.j.students.length === 1 && r.j.students[0].name === 'Student 1', 'student sees only self');
  // 095 watermark
  const rec = ctx.db
    .t('recordings')
    .insert({ sessionId: ids.sessions[0], state: 'complete', sha256: 'ab'.repeat(32) });
  r = await call(st1.token, 'GET', `/api/v1/b3/watermark/mine?recordingId=${rec.id}`);
  ok(r.s === 200 && /^WM-[0-9A-F]{8}$/.test(r.j.code), 'watermark code');
  const code = r.j.code;
  r = await call(adm.token, 'GET', `/api/v1/b3/watermark/trace?code=${code}`);
  ok(
    r.j.matches.some(m => m.externalId === 'ST001'),
    'trace finds viewer',
  );
  r = await call(st1.token, 'GET', `/api/v1/b3/watermark/trace?code=${code}`);
  ok(r.s === 403, 'student cannot trace');
  // 096 certificate
  r = await call(st1.token, 'POST', '/api/v1/b3/certificate', { cohortId: 'C2026-ICT', thresholdPct: 95 });
  ok(r.s === 409 && r.j.error === 'below_threshold', 'weak student denied certificate: ' + r.s);
  r = await call(st2.token, 'POST', '/api/v1/b3/certificate', { cohortId: 'C2026-ICT', thresholdPct: 1 });
  ok(r.s === 200 && r.j.verifyUrl, 'certificate issued');
  const url = r.j.verifyUrl;
  r = await call(null, 'GET', url);
  ok(r.j.valid === true && r.j.externalId === 'ST002', 'public verify valid');
  const bad = url.slice(0, -3) + (url.endsWith('aaa') ? 'bbb' : 'aaa');
  r = await call(null, 'GET', bad);
  ok(r.j.valid === false, 'tampered token invalid');
  r = await call(null, 'GET', url + '/print');
  ok(r.s === 200 && /Certificate of Attendance/.test(r.j), 'printable');
  r = await call(st2.token, 'POST', '/api/v1/b3/certificate', {
    cohortId: 'C2026-ICT',
    studentId: U('ST003').id,
    thresholdPct: 1,
  });
  ok(r.s === 403, 'cannot issue for others');
  r = await call(st2.token, 'POST', '/api/v1/b3/certificate', { cohortId: 'C2026-BUS', thresholdPct: 1 });
  ok(r.s === 403, 'not enrolled cohort denied');
  // 097-099
  r = await call(adm.token, 'GET', '/api/v1/b3/integrity/consent-gaps');
  ok(r.s === 200 && r.j.gaps.length > 0, 'consent gaps found in seeded data');
  r = await call(tr.token, 'GET', '/api/v1/b3/integrity/consent-gaps');
  ok(r.s === 403, 'trainer denied consent report');
  r = await call(adm.token, 'GET', '/api/v1/b3/integrity/retention-forecast?days=365');
  ok(r.s === 200 && Array.isArray(r.j.due), 'retention forecast');
  r = await call(adm.token, 'GET', `/api/v1/b3/integrity/hold-impact?sessionId=${ids.sessions[0]}`);
  ok(r.s === 200 && r.j.underHold === false && r.j.attendanceRows > 0, 'hold impact');
  await call(adm.token, 'POST', '/api/v1/admin/legal-holds', {
    sessionId: ids.sessions[0],
    reason: 'test hold for impact',
  });
  r = await call(adm.token, 'GET', '/api/v1/b3/integrity/holds-review');
  ok(r.j.holds.length === 1 && r.j.holds[0].review === 'ok', 'holds review');
  // 100 privileged anomaly
  for (let i = 0; i < 45; i++)
    ctx.audit.append({
      type: 'privileged.access',
      actorId: ctx.identity.ensure('TR002').id,
      actorRole: 'lead',
      payload: { path: '/x' + i },
    });
  await ctx.kit.automations.get('privileged-access-anomaly').run(true);
  ok(al('integrity.privileged').length >= 1, 'privileged anomaly alert');
  // 101 login anomaly
  for (let i = 0; i < 6; i++)
    await call(null, 'POST', '/api/v1/auth/login', { externalId: 'ST010', password: 'wrong' });
  await ctx.kit.automations.get('login-anomaly').run(true);
  ok(
    al('integrity.login').some(a => /ST010/.test(a.text)),
    'login burst alert',
  );
  // 102 manifest
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b3/evidence-manifest`);
  ok(r.s === 200 && r.j.signature && r.j.counts.chat >= 2, 'manifest built');
  const man = r.j;
  r = await call(adm.token, 'POST', '/api/v1/b3/evidence-manifest/verify', { manifest: man });
  ok(r.j.signatureValid === true && r.j.ledgerUnchanged === true, 'manifest verifies');
  r = await call(adm.token, 'POST', '/api/v1/b3/evidence-manifest/verify', {
    manifest: { ...man, counts: { ...man.counts, chat: 999 } },
  });
  ok(r.j.signatureValid === false, 'edited manifest rejected');
}
