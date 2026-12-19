// Known-answer tests for B8-071..B8-084 (reports and evidence). Binary outputs are checked with system unzip / raw bytes.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkClass, mkSess, ended, mkAtt, HOUR, DAY, YEAR } from '../lib/mk8.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, tr2, st1, st2 } = W;
  const uid = e => ctx.identity.ensure(e).id;
  const T = n => ctx.db.t(n);
  const bin = (tok, p) => call(tok, 'GET', p, undefined, { binary: true });
  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  const zlist = f => execFileSync('unzip', ['-Z1', f]).toString().trim().split('\n');
  const zread = (f, n) => execFileSync('unzip', ['-p', f, n]);
  const D1 = YEAR(1); // Mon 6 Jan 2036 Nairobi
  // B8-071
  const rc = mkClass(ctx, { title: 'Reg class' });
  const r1 = ended(ctx, rc, D1 + 9 * HOUR),
    r2 = ended(ctx, rc, D1 + DAY + 9 * HOUR);
  mkAtt(ctx, r1, 'ST001', 'present');
  mkAtt(ctx, r2, 'ST001', 'present');
  mkAtt(ctx, r1, 'ST002', 'late');
  mkAtt(ctx, r2, 'ST002', 'present');
  mkAtt(ctx, r1, 'ST003', 'absent');
  mkAtt(ctx, r2, 'ST003', 'absent');
  const q71 = '/api/v1/b8/reports/register.pdf?cohortId=C2026-ICT&month=2036-01';
  let p = await bin(tr.token, q71);
  const txt = p.buf ? p.buf.toString('latin1') : '';
  ok(
    p.s === 200 &&
      txt.startsWith('%PDF') &&
      txt.includes('2036-01') &&
      txt.includes('100%') &&
      txt.includes('0%'),
    'B8-071 register PDF with 100% and 0% rates ' + p.s,
  );
  ok(
    (await bin(tr.token, '/api/v1/b8/reports/register.pdf?cohortId=C2026-ICT&month=2036-1')).s === 400 &&
      (await bin(tr.token, '/api/v1/b8/reports/register.pdf?cohortId=C2026-ICT&month=2040-05')).s === 404 &&
      (await bin(st1.token, q71)).s === 403,
    'B8-071 bad month / empty month / student refused',
  );
  // B8-072
  const tc = mkClass(ctx, { title: 'Time class', lead: 'TR001' }),
    tc2 = mkClass(ctx, { title: 'Time class 2', lead: 'TR002' });
  const F = D1 + 40 * DAY;
  ended(ctx, tc, F + 9 * HOUR, 60, { actualEnd: F + 9 * HOUR + 90 * 60000 });
  ended(ctx, tc, F + DAY + 9 * HOUR, 60);
  ended(ctx, tc2, F + 9 * HOUR, 60);
  let ts = (await call(adm.token, 'GET', '/api/v1/b8/reports/timesheet?month=2036-02')).j;
  const a1 = ts.rows.find(x => x.trainerId === uid('TR001')),
    a2 = ts.rows.find(x => x.trainerId === uid('TR002'));
  ok(
    a1 &&
      a1.classes === 2 &&
      a1.actualHours === 2.5 &&
      a1.plannedHours === 2 &&
      a1.diffHours === 0.5 &&
      a2.actualHours === 1,
    'B8-072 delivered 2.5 h vs planned 2 h',
  );
  ts = (await call(tr.token, 'GET', '/api/v1/b8/reports/timesheet?month=2036-02')).j;
  ok(ts.rows.length === 1 && ts.rows[0].trainerId === uid('TR001'), 'B8-072 trainer sees only self');
  const cs = await call(adm.token, 'GET', '/api/v1/b8/reports/timesheet.csv?month=2036-02');
  ok(
    cs.s === 200 && cs.h.get('x-content-sha256') === sha(cs.j) && /2\.5/.test(cs.j),
    'B8-072 CSV hash header matches body',
  );
  ok(
    (await call(adm.token, 'GET', '/api/v1/b8/reports/timesheet?month=bad')).s === 400 &&
      (await call(st1.token, 'GET', '/api/v1/b8/reports/timesheet?month=2036-02')).s === 403,
    'B8-072 validation + role',
  );
  // B8-073
  const cc = mkClass(ctx, { title: 'Close class' });
  const M0 = D1 + 60 * DAY;
  const c1 = ended(ctx, cc, M0 + 9 * HOUR),
    c2 = ended(ctx, cc, M0 + DAY + 9 * HOUR);
  mkSess(ctx, cc, M0 + 2 * DAY + 9 * HOUR, M0 + 2 * DAY + 10 * HOUR, { status: 'cancelled' });
  for (const [sc, u] of [
    [8, 'ST001'],
    [6, 'ST002'],
    [3, 'ST003'],
  ])
    T('quiz_attempts').insert({
      quizId: 'qz8',
      sessionId: c1.id,
      userId: uid(u),
      submittedAt: M0,
      score: sc,
      max: 10,
    });
  const ym = new Date(M0 + 3 * HOUR).toISOString().slice(0, 10);
  const to = new Date(M0 + 10 * DAY + 3 * HOUR).toISOString().slice(0, 10);
  const cl = await call(tr.token, 'GET', `/api/v1/b8/reports/closing?cohortId=C2026-ICT&from=${ym}&to=${to}`);
  const rp = cl.j.report;
  ok(
    cl.s === 200 &&
      rp.planned === 3 &&
      rp.held === 2 &&
      rp.cancelled === 1 &&
      rp.quizAttempts === 3 &&
      rp.quizAvg === 56.7 &&
      /70: 1/.test(rp.bands),
    'B8-073 3 planned/2 held/1 cancelled, quiz avg 56.7 and bands',
  );
  const hh = await call(
    tr.token,
    'GET',
    `/api/v1/b8/reports/closing.html?cohortId=C2026-ICT&from=${ym}&to=${to}`,
  );
  ok(
    hh.s === 200 &&
      /<table>/.test(hh.j) &&
      !/https?:\/\//.test(hh.j) &&
      /Classes held<\/th><td>2</.test(hh.j),
    'B8-073 self-contained HTML',
  );
  ok(
    (await call(tr.token, 'GET', `/api/v1/b8/reports/closing?cohortId=C2026-ICT&from=${to}&to=${ym}`)).s ===
      400,
    'B8-073 reversed range refused',
  );
  // B8-074
  const kc = mkClass(ctx, { title: 'Catalogue class' });
  const k1 = ended(ctx, kc, D1 + 80 * DAY + 9 * HOUR),
    k2 = ended(ctx, kc, D1 + 81 * DAY + 9 * HOUR);
  T('recordings').insert({ sessionId: k1.id, state: 'complete', bytes: 2097152, durationMs: 3600000 });
  let rr = (await call(tr.token, 'GET', '/api/v1/b8/reports/recordings?cohortId=C2026-ICT')).j;
  const kr1 = rr.rows.find(x => x.sessionId === k1.id),
    kr2 = rr.rows.find(x => x.sessionId === k2.id);
  ok(
    kr1.state === 'complete' &&
      kr1.minutes === 60 &&
      kr1.mb === 2 &&
      kr2.state === 'none' &&
      rr.covered < rr.held,
    'B8-074 recording row and gap',
  );
  // B8-075
  const dc = mkClass(ctx, { title: 'Dispose class' });
  T('classes').update(dc.id, { policy: { ...dc.policy, retentionDays: 30 } });
  const nowT = Date.now();
  const dA = ended(ctx, dc, nowT - 40 * DAY),
    dB = ended(ctx, dc, nowT - 30.5 * DAY, 60);
  for (const s of [dA, dB])
    ctx.audit.append({
      type: 'recording.disposed',
      sessionId: s.id,
      actorId: 'system',
      targetId: 'rx' + s.id,
      payload: { sha256: 'abc' + s.id },
    });
  let rt = (await call(adm.token, 'GET', '/api/v1/b8/reports/retention-proof')).j;
  const pa = rt.rows.find(x => x.sessionId === dA.id),
    pb = rt.rows.find(x => x.sessionId === dB.id);
  ok(
    pa.onTime === 'late' &&
      pb.onTime === 'yes' &&
      /^[0-9a-f]{64}$/.test(rt.manifestSha256) &&
      pb.eventHash.length === 16,
    'B8-075 late vs on-schedule disposal',
  );
  ok((await call(tr.token, 'GET', '/api/v1/b8/reports/retention-proof')).s === 403, 'B8-075 admin only');
  // B8-076
  const oc = mkClass(ctx, { title: 'Outcome class' });
  T('classes').update(oc.id, { outcomes: ['Alpha skill', 'Beta skill'] });
  const o1 = ended(ctx, oc, D1 + 90 * DAY + 9 * HOUR),
    o2 = ended(ctx, oc, D1 + 91 * DAY + 9 * HOUR);
  T('sstate').insert({ id: o1.id + ':outcomes', v: { done: ['alpha SKILL'] } });
  T('materials').insert({ sessionId: o1.id, status: 'published', title: 'f', name: 'f', kind: 'file' });
  T('materials').insert({ sessionId: o1.id, status: 'draft', title: 'g', name: 'g', kind: 'file' });
  rr = (await call(tr.token, 'GET', '/api/v1/b8/reports/outcome-evidence?cohortId=C2026-ICT')).j;
  const oa = rr.rows.find(x => x.outcome === 'Alpha skill'),
    ob = rr.rows.find(x => x.outcome === 'Beta skill');
  ok(
    oa.sessions === 1 && oa.files === 1 && ob.sessions === 0 && rr.rows.indexOf(ob) < rr.rows.indexOf(oa),
    'B8-076 alpha evidenced once with 1 published file, beta none and listed first',
  );
  // B8-077
  const ec = mkClass(ctx, { title: 'Evidence class' });
  const e1 = ended(ctx, ec, D1 + 100 * DAY + 9 * HOUR),
    e2 = ended(ctx, ec, D1 + 101 * DAY + 9 * HOUR);
  mkAtt(ctx, e1, 'ST001', 'present');
  T('materials').insert({ sessionId: e2.id, status: 'published', title: 'f', name: 'f', kind: 'file' });
  rr = (await call(tr.token, 'GET', '/api/v1/b8/reports/evidence-completeness?cohortId=C2026-ICT')).j;
  const ev = rr.rows.find(x => x.classId === ec.id);
  ok(
    ev.held === 2 &&
      ev.evidencePct === 50 &&
      ev.attendance === 1 &&
      ev.materials === 1 &&
      ev.missing === 'assessment, recording',
    'B8-077 50% with named gaps',
  );
  // B8-078
  const oneC = mkClass(ctx, { title: 'One pager' });
  const op = ended(ctx, oneC, D1 + 110 * DAY + 9 * HOUR);
  mkAtt(ctx, op, 'ST001', 'present');
  mkAtt(ctx, op, 'ST002', 'absent');
  T('questions').insert({
    sessionId: op.id,
    userId: uid('ST001'),
    text: 'q?',
    status: 'open',
    createdAt: Date.now(),
  });
  T('recordings').insert({ sessionId: op.id, state: 'complete', sha256: 'deadbeefdeadbeefdeadbeef' });
  p = await bin(tr.token, `/api/v1/sessions/${op.id}/b8/one-pager.pdf`);
  const pt = p.buf ? p.buf.toString('latin1') : '';
  ok(
    p.s === 200 &&
      pt.startsWith('%PDF') &&
      pt.includes('deadbeefdeadbeef') &&
      pt.includes('One-pager') &&
      !pt.includes('ST001'),
    'B8-078 one-pager PDF',
  );
  ok(
    (await bin(st1.token, `/api/v1/sessions/${op.id}/b8/one-pager.pdf`)).s === 403,
    'B8-078 student refused',
  );
  // B8-079
  const { mask } = await import('../../src/services/b8/216-report/b8-079-chat-transcript-redacted.js');
  ok(
    mask('call +254 712 345 678 or mail a.b@c.co.ke now 12345') === 'call [phone] or mail [email] now 12345',
    'B8-079 mask rules',
  );
  const C = T('chat');
  for (const [i, x] of ['ring me 0712345678', 'mail me at who@x.com', 'plain'].entries())
    C.insert({
      sessionId: op.id,
      userId: uid('ST001'),
      name: 'Ann',
      role: 'student',
      text: x,
      kind: 'msg',
      ts: D1 + 110 * DAY + i * 1000,
    });
  C.insert({
    sessionId: op.id,
    userId: uid('ST001'),
    name: 'Ann',
    role: 'student',
    text: 'secret 0799999999',
    kind: 'msg',
    deleted: true,
    ts: D1 + 110 * DAY + 5000,
  });
  const ch = (await call(tr.token, 'GET', `/api/v1/sessions/${op.id}/b8/chat-redacted`)).j.result;
  ok(
    ch.messages === 3 &&
      !/0712|who@x|0799/.test(ch.text) &&
      /\[phone\]/.test(ch.text) &&
      /\[email\]/.test(ch.text) &&
      ch.sha256 === sha(ch.text),
    'B8-079 masked, deleted omitted, hash matches',
  );
  ok(
    ctx.audit.read().some(e => e.type === 'chat.exported_redacted' && e.payload.sha256 === ch.sha256),
    'B8-079 ledgered with hash',
  );
  // B8-080
  const pol = T('polls').insert({
    sessionId: op.id,
    type: 'single',
    question: 'Ready?',
    options: [
      { id: 'a', text: 'Yes' },
      { id: 'b', text: 'No' },
    ],
    anonymous: false,
    status: 'closed',
  });
  for (const [u, c] of [
    ['ST001', 'a'],
    ['ST002', 'a'],
    ['ST003', 'b'],
  ])
    T('poll_responses').insert({
      pollId: pol.id,
      sessionId: op.id,
      userId: uid(u),
      choices: [c],
      score: null,
    });
  const px = await bin(tr.token, `/api/v1/sessions/${op.id}/polls/${pol.id}/b8/results.xlsx`);
  fs.writeFileSync('/tmp/p8.xlsx', px.buf);
  let zok = true;
  try {
    execFileSync('unzip', ['-tq', '/tmp/p8.xlsx']);
  } catch {
    zok = false;
  }
  const names = zok ? zlist('/tmp/p8.xlsx') : [];
  const sh1 = zok ? zread('/tmp/p8.xlsx', 'xl/worksheets/sheet1.xml').toString() : '';
  let wf = true;
  try {
    execFileSync('python3', ['-c', 'import sys,xml.dom.minidom as m; m.parseString(sys.stdin.read())'], {
      input: sh1,
    });
  } catch {
    wf = false;
  }
  ok(
    px.s === 200 && zok && wf && names.includes('xl/worksheets/sheet2.xml') && /Yes/.test(sh1),
    'B8-080 valid xlsx (zip + well-formed XML) with Answers sheet',
  );
  const pol2 = T('polls').insert({
    sessionId: op.id,
    type: 'single',
    question: 'Anon?',
    options: [{ id: 'a', text: 'Yes' }],
    anonymous: true,
    status: 'closed',
  });
  T('poll_responses').insert({ pollId: pol2.id, sessionId: op.id, anonKey: 'k', choices: ['a'] });
  const px2 = await bin(tr.token, `/api/v1/sessions/${op.id}/polls/${pol2.id}/b8/results.xlsx`);
  fs.writeFileSync('/tmp/p8b.xlsx', px2.buf);
  ok(
    px2.s === 200 && !zlist('/tmp/p8b.xlsx').includes('xl/worksheets/sheet2.xml'),
    'B8-080 anonymous poll has no Answers sheet',
  );
  ok(
    (await bin(tr.token, `/api/v1/sessions/${op.id}/polls/nope/b8/results.xlsx`)).s === 404,
    'B8-080 unknown poll',
  );
  // B8-081
  const st = `/api/v1/b8/reports/statement.pdf?from=2036-01-01&to=2036-01-31`;
  const sp = await bin(st1.token, st);
  const code = sp.h.get('x-verification-code');
  const stt = sp.buf ? sp.buf.toString('latin1') : '';
  ok(
    sp.s === 200 && stt.startsWith('%PDF') && /^[0-9A-F]{16}$/.test(code) && stt.includes(code),
    'B8-081 statement PDF with 16-hex code',
  );
  const s1id = uid('ST001');
  const chk = (o = {}) =>
    call(
      null,
      'GET',
      '/api/v1/b8/public/statement-check?' +
        new URLSearchParams({
          studentId: s1id,
          from: '2036-01-01',
          to: '2036-01-31',
          classes: '2',
          attended: '2',
          late: '0',
          absent: '0',
          excused: '0',
          code,
          ...o,
        }),
    );
  const v = await chk();
  ok(v.s === 200 && v.j.valid === true, 'B8-081 public check accepts true figures');
  ok(
    (await chk({ attended: '1' })).j.valid === false &&
      (await chk({ code: 'AAAAAAAAAAAAAAAA' })).j.valid === false,
    'B8-081 tampered figures or code rejected',
  );
  ok((await chk({ classes: 'x' })).s === 400, 'B8-081 bad query 400');
  const sa = await bin(tr.token, st + '&studentId=' + uid('ST003'));
  ok(sa.s === 200 && sa.h.get('x-verification-code') !== code, 'B8-081 staff can issue for another student');
  ok((await bin(tr.token, st)).s === 400, 'B8-081 staff must name a student');
  // B8-082
  const lc = mkClass(ctx, { title: 'Late class', lead: 'TR001' }),
    lc2 = mkClass(ctx, { title: 'Late class 2', lead: 'TR002' });
  const L0 = D1 + 95 * DAY + 9 * HOUR;
  const la = ended(ctx, lc, L0, 60, { actualStart: L0 + 12 * 60000, actualEnd: L0 + 72 * 60000 }),
    lb = ended(ctx, lc, L0 + DAY, 60, {
      actualStart: L0 + DAY + 2 * 60000,
      actualEnd: L0 + DAY + 62 * 60000,
    }),
    lcs = ended(ctx, lc2, L0, 60, { actualStart: L0 + 30 * 60000, actualEnd: L0 + 90 * 60000 });
  const la1 = '/api/v1/b8/reports/late-starts?from=2036-04-01&to=2036-04-30';
  let lr = (await call(adm.token, 'GET', la1)).j;
  ok(
    lr.rows.some(x => x.sessionId === la.id && x.lateMin === 12) &&
      !lr.rows.some(x => x.sessionId === lb.id) &&
      lr.rows.some(x => x.sessionId === lcs.id && x.lateMin === 30) &&
      lr.rows[0].lateMin >= lr.rows[1].lateMin,
    'B8-082 only classes later than 5 min, worst first',
  );
  {
    const a = Date.parse('2036-04-01T00:00:00+03:00'),
      b = Date.parse('2036-04-30T00:00:00+03:00') + DAY;
    const mine = T('sessions').where(
      x =>
        x.actualStart &&
        x.plannedStart >= a &&
        x.plannedStart < b &&
        (x.substituteLeadId || ctx.kit.cls(x).leadId) === uid('TR001'),
    );
    const late = mine.filter(x => Math.round((x.actualStart - x.plannedStart) / 60000) > 5).length;
    const tr1 = lr.trainers.find(x => x.trainer === ctx.kit.userName(uid('TR001')));
    ok(
      tr1 &&
        tr1.started === mine.length &&
        tr1.late === late &&
        late >= 1 &&
        tr1.latePct === Math.round((1000 * late) / mine.length) / 10,
      'B8-082 per-trainer late share recomputed independently',
    );
  }
  // B8-083
  const dd = (await call(adm.token, 'GET', '/api/v1/b8/reports/data-dictionary?table=users')).j;
  ok(
    dd.rows.length > 3 &&
      dd.rows.find(x => x.field === 'name')?.example === '(withheld)' &&
      dd.rows.find(x => x.field === 'role')?.types === 'string',
    'B8-083 users: name withheld, role string',
  );
  const dd2 = (await call(adm.token, 'GET', '/api/v1/b8/reports/data-dictionary')).j;
  ok(
    dd2.tables > 20 &&
      !dd2.rows.some(x => x.table === 'chat' && x.field === 'text' && x.example !== '(withheld)'),
    'B8-083 all tables, chat text withheld',
  );
  ok((await call(tr.token, 'GET', '/api/v1/b8/reports/data-dictionary')).s === 403, 'B8-083 admin only');
  // B8-084
  const ap = '/api/v1/b8/reports/audit-pack.zip?cohortId=C2026-ICT&from=2036-01-01&to=2036-03-31';
  const az = await bin(adm.token, ap);
  fs.writeFileSync('/tmp/ap8.zip', az.buf || Buffer.alloc(0));
  let aok = true;
  try {
    execFileSync('unzip', ['-tq', '/tmp/ap8.zip']);
  } catch {
    aok = false;
  }
  const an = aok ? zlist('/tmp/ap8.zip') : [];
  ok(
    az.s === 200 &&
      aok &&
      [
        'manifest.json',
        'closing.json',
        'evidence-completeness.csv',
        'outcomes.csv',
        'register-2036-01.pdf',
      ].every(n => an.includes(n)),
    'B8-084 zip validates and holds the expected files',
  );
  if (aok) {
    const man = JSON.parse(zread('/tmp/ap8.zip', 'manifest.json'));
    const cj = man.files.find(f => f.name === 'closing.json');
    ok(
      cj &&
        cj.sha256 === sha(zread('/tmp/ap8.zip', 'closing.json')) &&
        man.files.every(f => an.includes(f.name)),
      'B8-084 manifest hashes match file contents',
    );
    ok(
      ctx.audit.read().some(e => e.type === 'report.exported' && e.payload.report === 'audit-pack8.zip'),
      'B8-084 ledgered',
    );
  }
  ok(
    (await bin(tr.token, ap)).s === 403 &&
      (await bin(adm.token, ap.replace('2036-03-31', '2039-03-31'))).s === 400 &&
      (await bin(adm.token, ap.replace('C2026-ICT', 'NOPE'))).s === 400,
    'B8-084 admin only, range limit, unknown cohort',
  );
}
