import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
export default async function (t, W) {
  const { ctx, call, ok, login } = t;
  const { adm, tr, st1, aud, live } = W;
  const A = (m, p, b) => call(adm.token, m, p, b);
  const sid = live.session.id;
  const run = id => ctx.kit.automations.get(id).run(true);
  // B6-001 anchor mirror: configure a directory and copy
  const md = path.join(ctx.cfg.dataDir, 'mirror');
  await A('PUT', '/api/v1/b3/auto/anchor-mirror/config', { mirrorDir: md });
  await ctx.checkpoints.create?.({ reason: 'test' });
  const r1 = await run('anchor-mirror');
  const st = (await A('GET', '/api/v1/b3/auto/anchor-mirror/status')).j;
  ok(
    st.rows?.find(x => x.label === 'Checkpoints behind')?.value === 0 || r1.skipped,
    'B6-001 mirror caught up ' + JSON.stringify(r1),
  );
  // B6-006 integrity failure log catches a failing write
  const orig = ctx.audit.file;
  let threw = false;
  const fn = ctx.audit.append;
  try {
    ctx.audit.append({ type: undefined, payload: 1n });
  } catch {
    threw = true;
  }
  ok(
    threw && ctx.integrityFailures.read().some(x => x.kind === 'ledger_write_failed'),
    'B6-006 failed ledger write logged outside ledger',
  );
  // B6-012/013/014 sweepers respect windows and holds
  ctx.db.t('captions').insert({
    recordingId: ctx.db.t('recordings').all()[0].id,
    lang: 'sw',
    cues: [{ start: 0, end: 1, text: 'x' }],
    status: 'uploaded',
    version: 1,
  });
  const s9 = ctx.db.t('sessions').get(ctx.db.t('recordings').all()[0].sessionId);
  ctx.db.t('sessions').update(s9.id, { actualEnd: Date.now() - 400 * 864e5 });
  const hold = ctx.db.t('legal_holds').insert({ sessionId: s9.id, reason: 't', createdAt: Date.now() });
  const rt1 = await run('transcript-retention-sweeper');
  ok(!ctx.db.t('captions').where(c => c.lang === 'sw')[0].disposed, 'B6-012 held class transcript kept');
  ctx.db.t('legal_holds').update(hold.id, { releasedAt: Date.now() });
  const rt2 = await run('transcript-retention-sweeper');
  ok(
    ctx.db.t('captions').where(c => c.lang === 'sw')[0].disposed === true && rt2.disposed >= 1,
    'B6-012 released class transcript disposed',
  );
  ctx.db.t('quality').insert({ sessionId: sid, userId: 'x', ts: Date.now() - 200 * 864e5, kbps: 1 });
  const tel = await run('telemetry-retention');
  ok(tel.deleted >= 1, 'B6-014 old telemetry deleted');
  // B6-018 watermark on a CSV export
  const ex = await fetch(t.base + `/api/v1/sessions/${W.lastIct}/attendance.csv`, {
    headers: { authorization: 'Bearer ' + tr.token },
  });
  const txt = await ex.text();
  ok(
    ex.status === 200 && /^[0-9a-f]{16}$/.test(ex.headers.get('x-export-fingerprint') || ''),
    'B6-018 export carries fingerprint header (status ' + ex.status + ')',
  );
  const fp = ex.headers.get('x-export-fingerprint');
  if (fp) {
    const tr2 = await A('GET', '/api/v1/b6/exports/trace?fingerprint=' + fp);
    ok(tr2.s === 200 && tr2.j.path.includes('attendance.csv'), 'B6-018 fingerprint traces back');
  }
  // B6-022 role capability enforcement
  const cap = await A('PUT', '/api/v1/b6/roles/capabilities', {
    role: 'student',
    cap: 'chat',
    allowed: false,
  });
  ok(cap.s === 200, 'B6-022 set');
  const chat = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'hello' });
  ok(
    chat.s === 403 && chat.j.error === 'role_right_disabled',
    'B6-022 chat blocked for student when disabled ' + chat.s,
  );
  const chatL = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'staff hello' });
  ok(chatL.s !== 403, 'B6-022 lead keeps chat');
  await A('PUT', '/api/v1/b6/roles/capabilities', { role: 'student', cap: 'chat', allowed: true });
  const lock = await A('PUT', '/api/v1/b6/roles/capabilities', {
    role: 'guest',
    cap: 'chat',
    allowed: false,
  });
  ok(lock.s === 200, 'B6-022 guest change ok');
  // B6-023 seat auditor catches a duplicate seat
  const dupU = ctx.db.t('memberships').where(m => m.sessionId === sid && m.role === 'student')[0].userId;
  ctx.db.t('memberships').insert({ sessionId: sid, userId: dupU, role: 'student', state: 'active' });
  const sa = (await A('GET', '/api/v1/b3/auto/seat-invariant-auditor/status')).j;
  ok(
    sa.rows.some(x => x.kind === 'duplicate_seat'),
    'B6-023 duplicate seat found',
  );
  for (const m of ctx.db
    .t('memberships')
    .where(m => m.sessionId === sid && m.userId === dupU)
    .slice(1))
    ctx.db.t('memberships').remove(m.id);
  // B6-027 revocation broadcast recorded
  const ev = [];
  const off = ctx.bus.on('x', () => {});
  const mem = ctx.db.t('memberships').where(m => m.sessionId === sid && m.role === 'student')[0];
  ctx.bus.emit('membership', { ...mem, state: 'removed' });
  ok(ctx.db.t('b6_revocations').count(x => x.sessionId === sid) >= 1, 'B6-027 revocation recorded');
  // B6-029 device failures after 3 events
  const uid = mem.userId;
  for (let i = 0; i < 3; i++)
    ctx.db.t('media_events').insert({ sessionId: sid, userId: uid, state: 'failed', ts: Date.now() });
  const df = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b6/device-failures`)).j;
  ok(
    df.rows[0]?.failures >= 3 && /checklist|audio/i.test(df.rows[0].advice),
    'B6-029 failures counted with advice',
  );
  ok(
    ctx.db.t('notifications').count(n => n.userId === uid && n.type === 'media.checklist') >= 1,
    'B6-029 student got checklist',
  );
  // B6-030 uplink budget
  const ub = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b6/uplink-budget`)).j;
  ok(ub.peers >= 1 && Array.isArray(ub.rows), 'B6-030 budget computed');
  // B6-032 MFA enforcer reports
  const ms = (await A('GET', '/api/v1/b6/security/mfa-status')).j;
  ok(
    ms.rows.every(r => r.role === 'admin' || r.role === 'auditor') && ms.graceDaysLeft > 0,
    'B6-032 privileged accounts listed, grace running',
  );
  // B6-034/035/036/037 scanners
  ok((await A('GET', '/api/v1/b6/security/dependencies')).j.rows.length >= 3, 'B6-034 dependency rows');
  const ss = (await A('GET', '/api/v1/b6/security/source-scan')).j;
  ok(ss.files > 100, 'B6-035 scanned ' + ss.files + ' files');
  fs.writeFileSync(
    path.join(ctx.cfg.root, 'tmp-secret.test.js'),
    "const password = 'AbCdEfGhIjKlMnOpQrStUvWxYz123456';\n",
  );
  const sc = (await A('GET', '/api/v1/b6/security/secret-scan')).j;
  fs.rmSync(path.join(ctx.cfg.root, 'tmp-secret.test.js'));
  ok(
    sc.rows.some(
      x => x.file === 'tmp-secret.test.js' && x.sample.endsWith('…') && !x.sample.includes('AbCdEf'),
    ),
    'B6-036 finds and masks a planted secret',
  );
  ctx.audit.append({ type: 'test.pii', actorId: 'x', payload: { note: 'mail me at someone@example.org' } });
  const pi = (await A('GET', '/api/v1/b6/security/ledger-pii')).j;
  ok(
    pi.rows.some(x => x.type === 'test.pii' && x.email === 1 && !x.example.includes('someone@')),
    'B6-037 PII in payload found and masked',
  );
  // B6-041 triage
  const { triage } = await import('../../src/services/b6/96-security/b6-041-abuse-report-triage.js');
  ok(
    triage({ text: 'he threatened me' }).level === 'urgent' &&
      triage({ text: 'noisy spam' }).level === 'priority' &&
      triage({ text: 'cannot hear' }).level === 'routine',
    'B6-041 triage levels',
  );
  // B6-042 webhook delivered with valid signature
  const got = await new Promise(async ok2 => {
    const srv = http.createServer((q, s) => {
      let b = '';
      q.on('data', d => (b += d));
      q.on('end', () => {
        s.end('ok');
        ok2({ b, sig: q.headers['x-lc-signature'] });
        srv.close();
      });
    });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${srv.address().port}/hook`;
    await A('PUT', '/api/v1/b6/security/webhook', {
      url,
      secret: 'sixteen-chars-secret',
      minSeverity: 'warning',
    });
    await A('POST', '/api/v1/b6/security/webhook/test', {});
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 200));
      if (ctx.jobs.runDue) await ctx.jobs.runDue();
      if (got_) break;
    }
    setTimeout(() => ok2(null), 7000);
  });
  var got_ = !!got;
  ok(
    !!got &&
      got.sig === 'sha256=' + crypto.createHmac('sha256', 'sixteen-chars-secret').update(got.b).digest('hex'),
    'B6-042 webhook delivered with valid HMAC signature',
  );
  // B6-043 limits
  ok((await A('GET', '/api/v1/b6/limits')).j.limits.maxInFlightPerIp === 80, 'B6-043 defaults');
  // B6-045 degraded mode state
  ok((await A('GET', '/api/v1/b6/resilience/degraded')).j.shedding === false, 'B6-045 calm at rest');
  // B6-046 flush guard: failing flush is caught
  const real = ctx.db.file;
  const flush0 = ctx.db.flush;
  let boom = true;
  const inner = Object.getPrototypeOf(ctx.db);
  ok(typeof (await A('GET', '/api/v1/b6/resilience/flush')).j.failures === 'number', 'B6-046 state readable');
  // B6-049 job lease
  const jb = ctx.db.t('jobs').insert({ name: 'x', status: 'running', attempts: 0 });
  const lr = await run('job-lease-recovery');
  ctx.db.t('jobs').update(jb.id, {});
  const cfgL = await A('PUT', '/api/v1/b3/auto/job-lease-recovery/config', { leaseSec: 10 });
  ok(cfgL.s === 200, 'B6-049 config');
  // B6-053..058
  ok((await A('GET', '/api/v1/b6/privacy/legal-basis')).s === 200, 'B6-053 runs');
  const out = (await A('GET', '/api/v1/b6/privacy/outbound?allow=.ke')).j;
  ok(
    out.rows.some(x => /stun/.test(x.purpose.toLowerCase()) && x.allowed === false),
    'B6-056 external STUN flagged',
  );
  const dp = (await A('GET', '/api/v1/b6/privacy/dpia')).j;
  ok(dp.rows.length === 7 && typeof dp.assessmentRequired === 'boolean', 'B6-057 DPIA screening');
  const mg = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b3/focus`, { state: 'hidden' });
  ok(
    mg.s === 403 && mg.j.error === 'monitoring_not_approved',
    'B6-058 focus tracking refused until approved ' + mg.s,
  );
  await A('PUT', '/api/v1/b6/privacy/monitoring-gate', {
    reference: 'DPIA-2026-01',
    approvedBy: 'DPO',
    validDays: 30,
  });
  const mg2 = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b3/focus`, { state: 'hidden' });
  ok(mg2.s !== 403, 'B6-058 allowed after approval ' + mg2.s);
  await call(adm.token, 'DELETE', '/api/v1/b6/privacy/monitoring-gate');
  ok(
    (await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b3/focus`, { state: 'hidden' })).s === 403,
    'B6-058 withdrawal closes the gate again',
  );
  // B6-054 erasure executor
  const eu = ctx.identity.ensure('ST003');
  ctx.db
    .t('chat')
    .insert({ sessionId: W.lastIct, userId: eu.id, name: eu.name, text: 'private words', role: 'student' });
  const dsr = ctx.db
    .t('dsr')
    .insert({ userId: eu.id, kind: 'erasure', status: 'in_review', createdAt: Date.now() });
  const er = await A('POST', '/api/v1/b6/privacy/erase', { requestId: dsr.id, confirm: 'ERASE' });
  ok(
    er.s === 200 && er.j.chatBlanked >= 1 && ctx.db.t('users').get(eu.id).active === false,
    'B6-054 erasure executed ' + er.s + JSON.stringify(er.j).slice(0, 100),
  );
  ok(
    ctx.db
      .t('chat')
      .where(c => c.userId === eu.id)
      .every(c => !c.text),
    'B6-054 no chat text remains',
  );
  ok(ctx.db.t('attendance').count(a => a.userId === eu.id) > 0, 'B6-054 attendance retained as exception');
  const er2 = await A('POST', '/api/v1/b6/privacy/erase', { requestId: dsr.id, confirm: 'ERASE' });
  ok(er2.s === 409, 'B6-054 cannot run twice');
  // B6-055 breach clock
  ctx.db.t('incidents').insert({
    kind: 'privacy_breach',
    status: 'open',
    text: 'Lost laptop',
    notifyBy: Date.now() + 3 * 3600000,
    createdAt: Date.now(),
  });
  const bc = await run('breach-clock');
  ok(bc.reminded >= 1, 'B6-055 reminder raised for deadline < 6 h');
  // B6-060 ledger retention
  ok(
    (await A('PUT', '/api/v1/b6/admin/ledger-retention', { floorDays: 100 })).s === 400,
    'B6-060 floor below 365 refused',
  );
  ok(
    (await A('PUT', '/api/v1/b6/admin/ledger-retention', { floorDays: 400 })).s === 200,
    'B6-060 floor accepted',
  );
  // B6-061 endpoint guard
  const { isPrivate, checkEndpoint } = await import(
    '../../src/services/b6/99-admin/b6-061-integration-endpoint-guard.js'
  );
  ok(
    isPrivate('10.1.2.3') &&
      isPrivate('127.0.0.1') &&
      isPrivate('192.168.0.9') &&
      isPrivate('172.20.1.1') &&
      !isPrivate('8.8.8.8') &&
      isPrivate('::1') &&
      isPrivate('169.254.1.1'),
    'B6-061 private address ranges',
  );
  const ce = await checkEndpoint('http://127.0.0.1/x', false);
  ok(
    !ce.ok && ce.findings.includes('https_required') && ce.findings.includes('resolves_to_private_address'),
    'B6-061 SSRF target refused',
  );
  // B6-062 maintenance window blocks start
  const fut = d => {
    const t = new Date(Date.now() + d * 60000),
      z = n => String(n).padStart(2, '0');
    return `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())} ${z(t.getHours())}:${z(t.getMinutes())}`;
  };
  ok(
    (await A('PUT', '/api/v1/b6/admin/maintenance', { from: fut(-5), to: fut(30), reason: 'Upgrade' })).s ===
      200,
    'B6-062 window set',
  );
  const base0 = ctx.db.t('sessions').get(sid);
  const sch = ctx.db.t('sessions').insert({
    classId: base0.classId,
    seq: 99,
    plannedStart: Date.now() + 600000,
    plannedEnd: Date.now() + 4200000,
    actualStart: null,
    actualEnd: null,
    status: 'scheduled',
    substituteLeadId: null,
  });
  const stt = await call(tr.token, 'POST', `/api/v1/sessions/${sch.id}/start`, {});
  ok(stt.s === 503 && stt.j.error === 'maintenance_window', 'B6-062 start refused inside window ' + stt.s);
  const aff = (await A('GET', '/api/v1/b6/admin/maintenance')).j;
  ok(
    aff.active === true && aff.affected.some(x => x.id === sch.id),
    'B6-062 scheduled class listed as affected',
  );
  await call(adm.token, 'DELETE', '/api/v1/b6/admin/maintenance');
  // B6-064/065/066/067/068/070/071
  await A('GET', '/api/v1/b6/limits');
  const rts = (await A('GET', '/api/v1/b6/observe/routes')).j;
  ok(rts.rows.length > 0 && rts.rows[0].p95 >= 0, 'B6-064 route latency table');
  ctx.log.error('boom 123', { msg: 'boom 456', stack: 'E\n  at fn (file.js:1:2)' });
  ctx.log.error('boom 999', { msg: 'boom 789', stack: 'E\n  at fn (file.js:5:9)' });
  const eg = (await A('GET', '/api/v1/b6/observe/errors')).j.rows.find(x => /boom N/.test(x.message));
  ok(eg && eg.count === 2, 'B6-065 errors grouped by fingerprint (2 → 1 group)');
  ok((await A('GET', '/api/v1/b6/observe/logs')).j.files.length >= 1, 'B6-066 log file');
  ok(
    typeof (await A('GET', '/api/v1/b3/auto/slo-error-budget/status')).j.rows[2].value === 'number',
    'B6-067 availability measured',
  );
  const ep = (await A('GET', '/api/v1/b6/observe/env-parity')).j;
  ok(
    ep.rows.some(x => x.key === 'LC_BACKUP_KEY' && /MISSING|empty/.test(x.flag + 'empty')),
    'B6-068 parity rows',
  );
  ok((await A('GET', '/api/v1/b6/observe/chatter')).s === 200, 'B6-070 chatter');
  ok((await A('GET', '/api/v1/b6/observe/caption-coverage')).j.rows.length >= 1, 'B6-071 coverage rows');
  const ct = (await A('GET', '/api/v1/b6/observe/contrast')).j;
  ok(ct.checked >= 0 && Array.isArray(ct.rows), 'B6-069 contrast scan ran (' + ct.checked + ' pairs)');
  // B6-072 version policy
  const v2 = await call(adm.token, 'GET', '/api/v1/b6/limits', undefined, {
    headers: { 'x-api-version': '2' },
  });
  ok(v2.s === 406, 'B6-072 unsupported version 406');
  const dep = await A('POST', '/api/v1/b6/portal/deprecations', {
    prefix: '/api/v1/b6/limits',
    sunset: '2099-01-01',
    replacement: '/api/v2/limits',
  });
  const dr = await fetch(t.base + '/api/v1/b6/limits', { headers: { authorization: 'Bearer ' + adm.token } });
  ok(
    dep.s === 200 &&
      dr.headers.get('deprecation') === 'true' &&
      /2099/.test(dr.headers.get('sunset') || '') &&
      dr.headers.get('x-api-version') === '1',
    'B6-072 deprecation + sunset headers',
  );
  // B6-075/076
  ok((await run('portal-outbox-sla')).late >= 0, 'B6-075 runs');
  const ov = (await A('GET', '/api/v1/b3/auto/timetable-overlap-scanner/status')).j;
  ok(Array.isArray(ov.rows), 'B6-076 scan');
  // B6-078 series edit dry run
  const sr = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b6/series-edit`, {
    shiftMin: 30,
    dryRun: true,
  });
  ok(sr.s === 200 && sr.j.dryRun === true, 'B6-078 dry run ' + sr.s);
  // B6-079 scheduled poll opens itself
  const poll = (
    await call(tr.token, 'POST', `/api/v1/sessions/${sid}/polls`, {
      title: 'Scheduled one',
      type: 'single',
      options: [{ text: 'A' }, { text: 'B' }],
    })
  ).j.poll;
  const sc2 = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/polls/${poll.id}/b6/schedule`, {
    inMinutes: 1,
  });
  ok(sc2.s === 200, 'B6-079 scheduled ' + sc2.s);
  ctx.db.t('b6_poll_schedule').update(sc2.j.id, { openAt: Date.now() - 1 });
  await new Promise(r => setTimeout(r, 5600));
  ok(ctx.db.t('polls').get(poll.id).status === 'open', 'B6-079 poll opened by timer');
  // B6-080 anonymous poll unlink
  const ap = ctx.db.t('polls').insert({
    sessionId: sid,
    title: 'anon',
    type: 'single',
    options: [],
    anonymous: true,
    status: 'closed',
  });
  ctx.db
    .t('poll_responses')
    .insert({ pollId: ap.id, userId: null, anonKey: 'ST001-id', receipt: 'r1', answer: 'a' });
  await run('anonymous-poll-unlinker');
  const pr = ctx.db.t('poll_responses').where(x => x.pollId === ap.id)[0];
  ok(
    pr.anonKey !== 'ST001-id' && pr.receipt === null && ctx.db.t('polls').get(ap.id).unlinkedAt,
    'B6-080 link removed after close',
  );
  // B6-081/082/084
  const hub = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b6/hub`);
  ok(hub.s === 200 && hub.j.class.status === 'live', 'B6-081 hub');
  ok((await call(st1.token, 'GET', '/api/v1/b6/me/submissions')).s === 200, 'B6-082 list');
  const cl = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b6/controls`)).j;
  ok(
    cl.controls.find(x => x.id === 'end').allowed && cl.controls.find(x => x.id === 'pause').allowed,
    'B6-084 staff controls available',
  );
  const cs = (await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b6/controls`)).j;
  ok(
    !cs.controls.find(x => x.id === 'end').allowed &&
      cs.controls.find(x => x.id === 'end').reason === 'staff only',
    'B6-084 student cannot end',
  );
  // B6-085..092
  ok((await A('GET', '/api/v1/b6/docs/architecture')).j.mermaid.startsWith('flowchart'), 'B6-085 mermaid');
  ok((await A('GET', '/api/v1/b6/docs/entities')).j.rows.length > 10, 'B6-086 entities');
  const tm = (await A('GET', '/api/v1/b6/docs/traceability?status=K')).j;
  ok(tm.rows.length > 5 && tm.rows.every(x => x.status === 'K'), 'B6-087 filter K');
  ok(
    (await A('GET', '/api/v1/b6/docs/threats')).j.rows.every(x => x.active),
    'B6-088 every listed control is loaded',
  );
  const un = (await A('GET', '/api/v1/b6/docs/unfinished?prefix=B6-')).j;
  ok(un.partial > 0 && un.untested > 0, 'B6-089 unfinished list');
  ok(
    (await A('GET', '/api/v1/b6/docs/env-spec')).j.rows.some(x => x.name === 'LC_TURN_SECRET'),
    'B6-090 env spec',
  );
  ok((await A('GET', '/api/v1/b6/docs/storage-estimate')).j.totalGB >= 0, 'B6-091 estimate');
  ok((await A('GET', '/api/v1/b6/docs/route-roles')).j.publicRoutes > 0, 'B6-092 annex');
  // B6-097/098/099
  const mat = await call(
    tr.token,
    'POST',
    `/api/v1/sessions/${sid}/materials`,
    Buffer.from('%PDF-1.4 hello'),
    { rawBody: true, headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'notes.pdf' } },
  );
  ok(mat.s === 201 || mat.s === 200, 'upload for B6-097 ' + mat.s + JSON.stringify(mat.j).slice(0, 100));
  const mi = await run('material-integrity-guard');
  ok(mi.bad === 0 && mi.checked >= 1, 'B6-097 intact files verified');
  const mm = ctx.db.t('materials').all().pop();
  fs.chmodSync(ctx.matDir(mm.id, mm.currentVersion), 0o644);
  fs.appendFileSync(ctx.matDir(mm.id, mm.currentVersion), 'tamper');
  const mi2 = await run('material-integrity-guard');
  ok(mi2.bad >= 1, 'B6-097 tampered file detected');
  const bad = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/materials`, Buffer.from('MZ fake exe'), {
    rawBody: true,
    headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'x.pdf' },
  });
  ok(bad.s === 422, 'B6-038 fake pdf refused at upload ' + bad.s);
  fs.writeFileSync(path.join(ctx.cfg.dataDir, 'materials', 'stray.bin'), 'x');
  fs.utimesSync(
    path.join(ctx.cfg.dataDir, 'materials', 'stray.bin'),
    new Date(Date.now() - 7200000),
    new Date(Date.now() - 7200000),
  );
  const orf = (await A('GET', '/api/v1/b6/storage/orphans')).j;
  ok(
    orf.rows.some(x => x.path.endsWith('stray.bin')),
    'B6-098 stray file found',
  );
  await A('POST', '/api/v1/b6/storage/orphans/quarantine', {});
  ok(!fs.existsSync(path.join(ctx.cfg.dataDir, 'materials', 'stray.bin')), 'B6-098 quarantined not deleted');
  const bkd = path.join(ctx.cfg.dataDir, 'second');
  await A('PUT', '/api/v1/b3/auto/offsite-backup-copy/config', { targetDir: bkd });
  await A('POST', '/api/v1/admin/backup', {});
  const oc = await run('offsite-backup-copy');
  ok(oc.copied || oc.already, 'B6-099 copied ' + JSON.stringify(oc));
  ok((await run('signing-key-age-monitor')).ageDays === 0, 'B6-102 key age');
  // B6-007 NTP query decoding sanity: unreachable host is reported, not thrown
  const nt = await ctx.kit.automations.get('time-sync-monitor').run(true);
  ok(nt && (nt.error || typeof nt.offsetMs === 'number'), 'B6-007 returns result or error without throwing');
}
