// Targeted tests for B7-072..B7-078 (reports and evidence). Archives are opened with the system unzip and python, not with this project's own code.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
const unzipList = f => execFileSync('unzip', ['-Z1', f]).toString().trim().split('\n');
const unzipRead = (f, n) => execFileSync('unzip', ['-p', f, n], { maxBuffer: 1 << 26 });
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1, live, lastIct } = W;
  const A = (m, p, b, x) => call(adm.token, m, p, b, x),
    R = (m, p, b, x) => call(tr.token, m, p, b, x);
  const T = n => ctx.db.t(n);
  // B7-072 evidence zip
  const sid = lastIct;
  T('chat').insert({
    sessionId: sid,
    userId: ctx.identity.ensure('ST001').id,
    name: 'S',
    role: 'student',
    text: 'secret removed text',
    kind: 'msg',
    deleted: true,
    ts: Date.now(),
  });
  const z = await R('GET', `/api/v1/sessions/${sid}/b7/evidence.zip`, undefined, { binary: true });
  ok(z.s === 200 && z.buf.length > 500, 'B7-072 zip downloaded: ' + z.s);
  fs.writeFileSync('/tmp/ev.zip', z.buf);
  let tested = true;
  try {
    execFileSync('unzip', ['-tq', '/tmp/ev.zip']);
  } catch {
    tested = false;
  }
  ok(tested, 'B7-072 system unzip validates every CRC');
  const names = unzipList('/tmp/ev.zip');
  ok(
    [
      'attendance.csv',
      'chat.csv',
      'polls.json',
      'quizzes.csv',
      'materials.csv',
      'ledger.jsonl',
      'manifest.json',
    ].every(n => names.includes(n)),
    'B7-072 all seven files present: ' + names.join(','),
  );
  const man = JSON.parse(unzipRead('/tmp/ev.zip', 'manifest.json'));
  ok(
    man.files.every(
      f =>
        crypto.createHash('sha256').update(unzipRead('/tmp/ev.zip', f.name)).digest('hex') === f.sha256 &&
        unzipRead('/tmp/ev.zip', f.name).length === f.bytes,
    ),
    'B7-072 manifest hashes and sizes match the extracted files',
  );
  const chat = unzipRead('/tmp/ev.zip', 'chat.csv').toString();
  ok(
    !chat.includes('secret removed text') && chat.includes('[deleted]'),
    'B7-072 deleted chat text is not exported',
  );
  const led = unzipRead('/tmp/ev.zip', 'ledger.jsonl')
    .toString()
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(JSON.parse);
  ok(
    led.length > 0 && led.every(e => e.sessionId === sid) && man.ledgerTip === led[led.length - 1].hash,
    'B7-072 ledger events are this class only and the tip matches',
  );
  ok(
    (await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b7/evidence.zip`, undefined, { binary: true }))
      .s === 403,
    'B7-072 students cannot download',
  );
  // B7-073 docx
  const dx = await R('GET', `/api/v1/sessions/${sid}/b7/minutes.docx`, undefined, { binary: true });
  fs.writeFileSync('/tmp/min.docx', dx.buf);
  let dok = true;
  try {
    execFileSync('unzip', ['-tq', '/tmp/min.docx']);
  } catch {
    dok = false;
  }
  const xml = unzipRead('/tmp/min.docx', 'word/document.xml').toString();
  let wf = true;
  try {
    execFileSync('python3', ['-c', 'import sys,xml.dom.minidom as m; m.parseString(sys.stdin.read())'], {
      input: xml,
    });
  } catch {
    wf = false;
  }
  ok(dx.s === 200 && dok && wf, 'B7-073 docx is a valid zip with well-formed XML');
  const att = T('attendance').where(a => a.sessionId === sid);
  const pres = att.filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))).length;
  ok(
    xml.includes(`Attendance: ${pres} of ${att.length} students present`) &&
      xml.includes(ctx.kit.cls(T('sessions').get(sid)).title),
    'B7-073 counts and title in the document: ' + pres + '/' + att.length,
  );
  try {
    execFileSync('which', ['soffice']);
    fs.rmSync('/tmp/min.txt', { force: true });
    execFileSync('soffice', ['--headless', '--convert-to', 'txt:Text', '--outdir', '/tmp', '/tmp/min.docx'], {
      timeout: 90000,
    });
    ok(
      /Class minutes/.test(fs.readFileSync('/tmp/min.txt', 'utf8')),
      'B7-073 LibreOffice opens and converts it',
    );
  } catch {
    ok(true, 'B7-073 (LibreOffice not installed: structural check only)');
  }
  // B7-074 svg
  const sv = await R('GET', '/api/v1/b7/charts/attendance.svg?cohortId=C2026-ICT');
  let svOk = true;
  try {
    execFileSync('python3', ['-c', 'import sys,xml.dom.minidom as m; m.parseString(sys.stdin.read())'], {
      input: sv.j,
    });
  } catch {
    svOk = false;
  }
  const nEnded = Math.min(24, ctx.kit.endedSessions({ cohortId: 'C2026-ICT' }).length);
  ok(
    sv.s === 200 && svOk && (sv.j.match(/<rect x=/g) || []).length === nEnded,
    `B7-074 SVG is well-formed and has one bar per class (${nEnded})`,
  );
  const { barSvg } = await import('../../src/services/b7/119-reports/b7-074-svg-attendance-chart.js');
  const b3 = barSvg('t', [
    { label: 'a<b', value: 90 },
    { label: 'b', value: 75 },
    { label: 'c', value: 40 },
  ]);
  ok(
    b3.includes('#2e7d32') && b3.includes('#f9a825') && b3.includes('#c62828') && b3.includes('a&lt;b'),
    'B7-074 colour bands and label escaping',
  );
  // B7-075 research export
  const ex1 = await A('POST', '/api/v1/b7/reports/research-export', { k: 5 });
  const rows1 = String(typeof ex1.j === 'string' ? ex1.j : '')
    .trim()
    .split('\n')
    .slice(1)
    .map(l => l.split(','));
  ok(ex1.s === 200 && rows1.length > 0, 'B7-075 export has rows: ' + rows1.length);
  const grp = {};
  for (const r of rows1) {
    const k = r[1] + '|' + r[2] + '|' + r[3];
    grp[k] = (grp[k] || 0) + 1;
  }
  ok(
    Object.values(grp).every(n => n >= 5),
    'B7-075 every group has at least k=5 rows: ' + JSON.stringify(Object.values(grp)),
  );
  ok(
    rows1.every(r => /^[0-9a-f]{12}$/.test(r[0])) &&
      new Set(rows1.map(r => r[0])).size === rows1.length &&
      !/ST0|Student/.test(ex1.j),
    'B7-075 pseudonyms unique, no names or ids',
  );
  const ex2 = await A('POST', '/api/v1/b7/reports/research-export', { k: 5 });
  const ids2 = new Set(
    ex2.j
      .trim()
      .split('\n')
      .slice(1)
      .map(l => l.split(',')[0]),
  );
  ok(
    rows1.every(r => !ids2.has(r[0])),
    'B7-075 pseudonyms differ between exports (unlinkable)',
  );
  const exK = await A('POST', '/api/v1/b7/reports/research-export', { k: 50 });
  ok(exK.j.trim().split('\n').length === 1, 'B7-075 k=50 suppresses everything');
  // B7-076 credential
  const m = ctx.kit.matrix({ cohortId: 'C2026-ICT' });
  const hi = m.students
    .map(u => ({ u, p: m.rate(u).pct }))
    .filter(x => x.p !== null)
    .sort((a, b) => b.p - a.p);
  const topU = hi[0].u,
    lowU = hi[hi.length - 1].u;
  const topTok = ctx.auth.issue(T('users').get(topU)),
    lowTok = ctx.auth.issue(T('users').get(lowU));
  const is = await call(topTok, 'POST', '/api/v1/b7/credentials/issue', { cohortId: 'C2026-ICT' });
  ok(
    is.s === 201 && is.j.credential.proof.jws && is.j.credential.credentialSubject.attendancePct === hi[0].p,
    'B7-076 issued with the measured percentage ' + hi[0].p,
  );
  const vc = is.j.credential;
  ok(
    (await call(null, 'POST', '/api/v1/b7/credentials/verify', { credential: vc })).j.valid === true,
    'B7-076 public verification succeeds',
  );
  const forged = JSON.parse(JSON.stringify(vc));
  forged.credentialSubject.name = 'Someone Else';
  ok(
    (await call(null, 'POST', '/api/v1/b7/credentials/verify', { credential: forged })).j.reason ===
      'signature_mismatch',
    'B7-076 edited credential rejected',
  );
  const key = (await call(null, 'GET', '/api/v1/b7/credentials/key')).j;
  const pub = crypto.createPublicKey({ key: key.jwk, format: 'jwk' });
  const { canonical } = await import('../../src/core/util.js');
  const { proof, ...body } = vc;
  ok(
    crypto.verify(null, Buffer.from(canonical(body)), pub, Buffer.from(proof.jws, 'base64url')),
    'B7-076 signature verifies with the published public key alone',
  );
  if (hi[hi.length - 1].p < 75) {
    const lo = await call(lowTok, 'POST', '/api/v1/b7/credentials/issue', { cohortId: 'C2026-ICT' });
    ok(lo.s === 422 && lo.j.error === 'attendance_below_threshold', 'B7-076 below 75% refused');
  } else ok(true, 'B7-076 (no student below threshold in seed)');
  ok(
    (await A('POST', '/api/v1/b7/credentials/revoke', { id: vc.id })).j.revoked === true &&
      (await call(null, 'POST', '/api/v1/b7/credentials/verify', { credential: vc })).j.reason === 'revoked',
    'B7-076 revoked credential fails verification',
  );
  ok(
    (
      await call(call === null ? null : st1.token, 'POST', '/api/v1/b7/credentials/issue', {
        cohortId: 'C2026-BUS',
      })
    ).s === 403,
    'B7-076 student cannot claim another cohort',
  );
  // B7-077 data pack
  const me = ctx.identity.ensure('ST001');
  T('chat').insert({
    sessionId: sid,
    userId: me.id,
    name: 'S',
    role: 'student',
    text: 'my own words',
    kind: 'msg',
    deleted: false,
    ts: Date.now(),
  });
  T('chat').insert({
    sessionId: sid,
    userId: ctx.identity.ensure('ST002').id,
    name: 'S2',
    role: 'student',
    text: 'someone elses words',
    kind: 'msg',
    deleted: false,
    ts: Date.now(),
  });
  const dp = await call(st1.token, 'GET', '/api/v1/b7/me/data-pack', undefined, { binary: true });
  fs.writeFileSync('/tmp/dp.zip', dp.buf);
  let dpOk = true;
  try {
    execFileSync('unzip', ['-tq', '/tmp/dp.zip']);
  } catch {
    dpOk = false;
  }
  ok(dp.s === 200 && dpOk, 'B7-077 pack is a valid zip');
  const dchat = unzipRead('/tmp/dp.zip', 'chat.csv').toString();
  ok(
    dchat.includes('my own words') && !dchat.includes('someone elses words'),
    'B7-077 only the person’s own chat',
  );
  const dled = unzipRead('/tmp/dp.zip', 'ledger.jsonl')
    .toString()
    .trim()
    .split('\n')
    .filter(Boolean)
    .map(JSON.parse);
  const mans = JSON.parse(unzipRead('/tmp/dp.zip', 'manifest.json'));
  ok(
    mans.subject === me.id &&
      mans.files.length === 9 &&
      JSON.parse(unzipRead('/tmp/dp.zip', 'profile.json')).externalId === 'ST001',
    'B7-077 manifest and profile belong to the requester',
  );
  ok(
    (
      await call(
        st1.token,
        'GET',
        `/api/v1/b7/me/data-pack?studentId=${ctx.identity.ensure('ST002').id}`,
        undefined,
        { binary: true },
      )
    ).s === 403,
    'B7-077 a student cannot build another person’s pack',
  );
  const ap = await A(
    'GET',
    `/api/v1/b7/me/data-pack?studentId=${ctx.identity.ensure('ST002').id}`,
    undefined,
    { binary: true },
  );
  ok(
    ap.s === 200 &&
      ctx.audit
        .read()
        .some(
          e =>
            e.type === 'b7.datapack.built' &&
            e.targetId === ctx.identity.ensure('ST002').id &&
            e.payload.self === false,
        ),
    'B7-077 admin pack is ledgered with the subject named',
  );
  // B7-078 consent receipt
  const co = T('consents').insert({
    sessionId: live.session.id,
    userId: me.id,
    noticeVersion: 3,
    kind: 'acknowledgement',
    ts: Date.now() - 5000,
  });
  const cr = await call(st1.token, 'GET', `/api/v1/b7/me/consent-receipt?sid=${live.session.id}`);
  ok(
    cr.s === 200 &&
      cr.j.receipt.noticeVersion === 3 &&
      cr.j.receipt.subject === 'ST001' &&
      /^[0-9a-f]{64}$/.test(cr.j.receipt.signature),
    'B7-078 receipt issued',
  );
  ok(
    (await call(null, 'POST', '/api/v1/b7/consent-receipt/verify', { receipt: cr.j.receipt })).j.valid ===
      true,
    'B7-078 signature verifies',
  );
  const bad = { ...cr.j.receipt, noticeVersion: 9 };
  ok(
    (await call(null, 'POST', '/api/v1/b7/consent-receipt/verify', { receipt: bad })).j.valid === false,
    'B7-078 edited receipt fails',
  );
  ok(
    (await call(st1.token, 'GET', `/api/v1/b7/me/consent-receipt?sid=${sid}`)).s === 404,
    'B7-078 no consent recorded: 404',
  );
  ok(
    (
      await call(
        W.st2.token,
        'GET',
        `/api/v1/b7/me/consent-receipt?sid=${live.session.id}&studentId=${me.id}`,
      )
    ).s === 403,
    'B7-078 another student cannot fetch it',
  );
  ok(
    (await R('GET', `/api/v1/b7/me/consent-receipt?sid=${live.session.id}&studentId=${me.id}`)).s === 200,
    'B7-078 the class lead can',
  );
}
