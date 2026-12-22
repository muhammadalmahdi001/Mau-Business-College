// Targeted tests for trainer assistant, data-quality, governance, comms, platform, integration, assessment and report services.
import crypto from 'node:crypto';
import http from 'node:http';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { tr, tr2, adm, aud, st1, st2, U, lastIct, ids } = W;
  const CO = 'C2026-ICT';
  const DAY = 86400000,
    now = Date.now();
  const A = ['present', 'late', 'left_early'];
  const me = U('ST001').id,
    u2 = U('ST002').id,
    u3 = U('ST003').id;
  const G = (tok, p) => call(tok, 'GET', p);
  const auto = id => ctx.kit.automations.get(id);
  const sLast = ctx.db.t('sessions').get(lastIct),
    kLast = ctx.kit.cls(sLast);
  // ---------- trainer assistant ----------
  const fs0 = ctx.db.t('feedback').count();
  const kF = ctx.db
    .t('classes')
    .insert({ ...kLast, id: undefined, createdAt: undefined, title: 'Trend class' });
  [2, 3, 4, 5].forEach((c, i) => {
    const sF = ctx.db.t('sessions').insert({
      classId: kF.id,
      seq: i + 1,
      plannedStart: now - (10 - i) * DAY,
      plannedEnd: now - (10 - i) * DAY + 3600000,
      actualStart: now - (10 - i) * DAY,
      actualEnd: now - (10 - i) * DAY + 3600000,
      status: 'ended',
      substituteLeadId: null,
    });
    for (const u of [me, u2])
      ctx.db.t('feedback').insert({
        sessionId: sF.id,
        userId: u,
        clarity: c,
        pace: 3,
        tech: 5 - (i % 2) * 0,
        comment: '',
        ts: now,
      });
  });
  const ft = (await G(tr.token, '/api/v1/b5/trainer/feedback-trend')).j;
  const tcr = ft.rows.find(r => r.title === 'Trend class');
  ok(
    tcr &&
      tcr.sessions === 4 &&
      tcr.clarityTrend === 'improving' &&
      tcr.paceTrend === 'steady' &&
      tcr.clarity === 3.5,
    'B5-058 improving clarity 2→5, steady pace, average 3.5',
  );
  const oc = (await G(tr.token, '/api/v1/b5/trainer/outcome-coverage')).j;
  ok(
    oc.rows.length >= 1 && oc.rows.every(r => r.covered <= r.declared && r.pct >= 0 && r.pct <= 100),
    'B5-050 coverage within bounds',
  );
  const ocS = ctx.db.t('sessions').where(s => s.classId === kLast.id)[0];
  ctx.db.t('sstate').insert({
    id: ocS.id + ':outcomes',
    sessionId: ocS.id,
    name: 'outcomes',
    v: { done: ['explain concepts'] },
  });
  const oc2 = (await G(tr.token, '/api/v1/b5/trainer/outcome-coverage')).j.rows.find(
    r => r.title === kLast.title,
  );
  ok(
    oc2.covered === 1 && oc2.pct === Math.round(1000 / oc2.declared) / 10,
    'B5-050 ticked outcome matched case-insensitively',
  );
  const cs = (await G(tr.token, '/api/v1/b5/trainer/cohort-standing')).j;
  ok(
    cs.rows.some(r => r.mine && r.cohortId === CO) &&
      cs.rows.filter(r => !r.mine).every(r => r.cohortId === 'other cohort'),
    'B5-054 other trainers’ cohorts anonymised',
  );
  const cs2 = (await G(adm.token, '/api/v1/b5/trainer/cohort-standing')).j;
  ok(
    cs2.rows.every(r => r.cohortId !== 'other cohort'),
    'B5-054 admin sees all cohort names',
  );
  const ab = (await G(tr.token, '/api/v1/b5/trainer/agenda-budget?days=30')).j;
  ok(
    Array.isArray(ab.rows) &&
      ab.rows.every(
        r =>
          ['no agenda', 'good'].includes(r.verdict) ||
          r.verdict.startsWith('over') ||
          r.verdict.startsWith('thin'),
      ),
    'B5-049 verdicts valid',
  );
  const ps = ctx.db.t('chat').insert({
    sessionId: lastIct,
    userId: me,
    name: 'Student 1',
    role: 'student',
    text: 'Can I get an extension?',
    kind: 'msg',
    to: tr.user?.id || ctx.kit.leadIdOf(sLast),
    ts: now - 40 * 60000,
    deleted: false,
  });
  const pm0 = (await G(tr.token, '/api/v1/b5/trainer/private-sla?limit=15')).j;
  ok(
    pm0.rows.some(r => r.text.includes('extension') && r.ageMin >= 39),
    'B5-051 unanswered private message listed with age',
  );
  ctx.db.t('chat').insert({
    sessionId: lastIct,
    userId: ctx.kit.leadIdOf(sLast),
    name: 'Lead',
    role: 'lead',
    text: 'Yes, until Friday',
    kind: 'msg',
    to: me,
    ts: now - 30 * 60000,
    deleted: false,
  });
  const pm1 = (await G(tr.token, '/api/v1/b5/trainer/private-sla?limit=15')).j;
  ok(!pm1.rows.some(r => r.text.includes('extension')), 'B5-051 answered message removed');
  const hp = (await G(tr.token, `/api/v1/sessions/${lastIct}/b5/handover`)).j;
  ok(
    hp.class.title === kLast.title &&
      hp.rosterSize > 0 &&
      hp.needAttention.length > 0 &&
      hp.needAttention[0].score >= (hp.needAttention[1]?.score ?? 0),
    'B5-053 handover pack assembled with ranked students',
  );
  ok((await G(st1.token, `/api/v1/sessions/${lastIct}/b5/handover`)).s === 403, 'B5-053 students refused');
  const qh = ctx.db.t('questions').insert({
    sessionId: lastIct,
    userId: me,
    name: 'S1',
    text: 'why?',
    segmentId: 'seg1',
    status: 'open',
    votes: [u2, u3],
  });
  ctx
    .sstate(lastIct, 'agenda', { items: [], currentId: null })
    .items.push({ id: 'seg1', title: 'Subnetting', minutes: 10, done: true });
  const hs = (await G(tr.token, `/api/v1/sessions/${lastIct}/b5/question-hotspots`)).j;
  ok(
    hs.rows[0].segment === 'Subnetting' &&
      hs.rows[0].questions === 1 &&
      hs.rows[0].votes === 2 &&
      hs.rows[0].perMin === 0.1,
    'B5-055 hotspot per minute computed',
  );
  // ---------- data quality ----------
  for (let i = 0; i < 2; i++)
    ctx.db
      .t('notifications')
      .insert({ userId: me, type: 'test.dup', title: 'Same', body: 'Same body', read: false, channels: {} });
  const dn = (await G(adm.token, '/api/v1/b5/quality/duplicate-notifications')).j;
  ok(
    dn.rows.some(r => r.type === 'test.dup' && r.copies === 2),
    'B5-069 duplicate pair found',
  );
  ok((await G(tr.token, '/api/v1/b5/quality/duplicate-notifications')).s === 403, 'B5-069 admin only');
  const ghost = ctx.db.t('sessions').find(s => s.status === 'ended' && s.id !== lastIct);
  ctx.db.t('memberships').insert({
    sessionId: ghost.id,
    userId: u3,
    role: 'student',
    state: 'left',
    displayName: 'x',
    joinedAt: ghost.actualStart + 1000,
  });
  const exists = ctx.db.t('attendance').find(a => a.sessionId === ghost.id && a.userId === u3);
  if (exists) ctx.db.t('attendance').remove(exists.id);
  const ma = (await G(adm.token, '/api/v1/b5/quality/missing-attendance')).j;
  ok(
    ma.rows.some(r => r.missing >= 1 && r.names.includes(ctx.kit.userName(u3))),
    'B5-070 admitted student without record found',
  );
  ctx.db
    .t('recordings')
    .insert({ sessionId: ghost.id, state: 'complete', durationMs: 5 * 60000, startedAt: ghost.actualStart });
  const rl = (await G(adm.token, '/api/v1/b5/quality/recording-length')).j;
  ok(
    rl.rows.some(r => r.recMin === 5 && r.ratio < 0.2),
    'B5-071 5-minute recording of a 58-minute class flagged',
  );
  const qz = ctx.db.t('quizzes').get(ids.quizzes[0]);
  ctx.db.t('quiz_attempts').insert({
    quizId: qz.id,
    sessionId: qz.sessionId,
    userId: me,
    startedAt: now,
    answers: { zzz: ['o1'] },
    submittedAt: now - 5000,
    score: 99,
    max: 6,
  });
  const ai = (await G(adm.token, '/api/v1/b5/quality/attempt-integrity')).j;
  const p = ai.rows.map(r => r.problem).join('|');
  ok(
    p.includes('submitted before it started') &&
      p.includes('outside 0..6') &&
      p.includes('unknown questions'),
    'B5-072 three problems on one attempt',
  );
  const pl = ctx.db.t('polls').find(x => x.sessionId === lastIct);
  ctx.db
    .t('poll_responses')
    .insert({ pollId: pl.id, sessionId: lastIct, userId: me, score: 1, submittedAt: now });
  ctx.db
    .t('poll_responses')
    .insert({ pollId: pl.id, sessionId: lastIct, userId: me, score: 0, submittedAt: now });
  const dp = (await G(adm.token, '/api/v1/b5/quality/duplicate-poll-responses')).j;
  ok(
    dp.rows.some(r => r.copies === 2 && r.scoresDiffer),
    'B5-074 duplicate poll answers with differing scores',
  );
  const f0 = ctx.db.t('feedback').find(f => f.sessionId === lastIct);
  ctx.db.t('feedback').update(f0.id, { clarity: 9 });
  const fv = (await G(adm.token, '/api/v1/b5/quality/feedback')).j;
  ok(
    fv.rows.some(r => r.problem === 'clarity = 9'),
    'B5-075 out-of-range rating found',
  );
  ctx.db.t('sessions').update(ghost.id, { substituteLeadId: U('ST004').id });
  const sc = (await G(adm.token, '/api/v1/b5/quality/substitution')).j.rows
    .filter(r => r.at === ghost.plannedStart)
    .map(r => r.problem);
  ok(
    sc.includes('no substitution record') && sc.some(x => x.includes('not a trainer')),
    'B5-076 substitute problems',
  );
  ctx.db.t('sessions').update(ghost.id, { substituteLeadId: null });
  ctx.db.t('classes').update(kLast.id, { policy: { ...kLast.policy, maxParticipants: 1, graceMin: 99 } });
  const po = (await G(adm.token, '/api/v1/b5/quality/policy-sanity')).j;
  ok(
    po.rows.some(r => r.problem.includes('participant limit 1')) &&
      po.rows.some(r => r.problem.includes('grace 99')),
    'B5-077 contradictory policy found',
  );
  ctx.db.t('classes').update(kLast.id, { policy: kLast.policy });
  const ab2 = ctx.db.t('attendance').find(a => a.sessionId === lastIct && a.userId === me);
  ctx.db.t('attendance').update(ab2.id, {
    computed: { ...ab2.computed, attendedMs: 40 * 60000 },
    technicalStatus: 'absent',
    officialStatus: 'absent',
  });
  const mr = (await G(adm.token, '/api/v1/b5/quality/member-attendance?min=10')).j;
  ok(
    mr.rows.some(r => r.name === ctx.kit.userName(me) && r.minutes === 40),
    'B5-078 40 attended minutes recorded absent',
  );
  const ch = ctx.db.t('chat').insert({
    sessionId: lastIct,
    userId: me,
    name: 'S1',
    role: 'student',
    text: 'late',
    kind: 'msg',
    to: null,
    deleted: false,
    ts: sLast.actualEnd + 5 * 3600000,
  });
  const ct = (await G(adm.token, '/api/v1/b5/quality/chat-timestamps')).j;
  ok(
    ct.rows.some(r => r.kind === 'long after end' && r.offMin >= 239),
    'B5-073 message 5 hours after the end flagged',
  );
  // ---------- governance ----------
  const fp = (await G(adm.token, `/api/v1/b5/governance/footprint?uid=${me}`)).j;
  ok(
    fp.counts.attendance === ctx.db.t('attendance').count(a => a.userId === me) &&
      fp.counts.chat === ctx.db.t('chat').count(c => c.userId === me) &&
      fp.totalRecords === Object.values(fp.counts).reduce((a, b) => a + b, 0),
    'B5-080 footprint counts equal raw counts',
  );
  ok((await G(tr.token, `/api/v1/b5/governance/footprint?uid=${me}`)).s === 403, 'B5-080 trainers refused');
  ok((await G(aud.token, `/api/v1/b5/governance/footprint?uid=${me}`)).s === 200, 'B5-080 auditor allowed');
  const rec = ctx.db.t('recordings').find(r => r.sessionId === lastIct);
  for (let i = 0; i < 3; i++)
    ctx.db.t('rec_views').insert({ recordingId: rec.id, userId: u2, download: true, ts: now });
  const ra = (await G(adm.token, '/api/v1/b5/governance/recording-access?dl=3')).j;
  ok(
    ra.rows.find(r => r.name === ctx.kit.userName(u2)).downloads === 3 &&
      ra.rows.find(r => r.name === ctx.kit.userName(u2)).flags.includes('3 downloads'),
    'B5-081 three downloads flagged',
  );
  ctx.db.t('classes').insert({
    ...kLast,
    id: undefined,
    createdAt: undefined,
    title: 'Call mary.w@example.com or 0712345678',
    description: 'x',
  });
  const pi = (await G(adm.token, '/api/v1/b5/governance/pii-metadata')).j;
  ok(
    pi.rows.some(r => r.kind === 'e-mail') &&
      pi.rows.some(r => r.kind === 'phone') &&
      !JSON.stringify(pi).includes('mary.w@example.com') &&
      !JSON.stringify(pi).includes('0712345678'),
    'B5-084 PII found and masked',
  );
  const da = (await G(adm.token, '/api/v1/b5/governance/dormant-accounts?days=1')).j;
  const seen = new Set(
    ctx.audit
      .read()
      .filter(e => e.actorId)
      .map(e => e.actorId),
  );
  const expD = ctx.db.t('users').count(u => u.active && u.role !== 'student' && !seen.has(u.id));
  ok(
    da.rows.every(r => r.role !== 'student') && da.rows.filter(r => r.lastSeen === null).length === expD,
    `B5-085 never-seen privileged accounts ${expD}`,
  );
  const au = (await G(adm.token, '/api/v1/b5/governance/audit-summary?days=30')).j;
  ok(au.total > 0 && au.rows.length > 0, 'B5-079 audit summary has events');
  // ---------- comms ----------
  const rd0 = await call(st1.token, 'POST', '/api/v1/notifications/read', {});
  ok(rd0.s === 200, 'mark read ok');
  const rl2 = (await G(adm.token, '/api/v1/b5/comms/read-latency')).j;
  ok(rl2.rows.length >= 1 && ctx.db.t('b5_notif_read').count() >= 1, 'B5-088 read times recorded');
  const ld = (await G(adm.token, '/api/v1/b5/comms/lead-time')).j;
  ok(ld.rows.length === 5 && typeof ld.recommendation === 'string', 'B5-089 lead-time buckets');
  const ics = (await G(st1.token, '/api/v1/b3/ics/me')).j;
  const tok = ics.url.split('/').pop();
  const ic = await call(null, 'GET', '/api/v1/b3/ics/' + tok);
  ok(ic.s === 200, 'ics feed fetch ok (' + ic.s + ')');
  const ih = (await G(adm.token, '/api/v1/b5/comms/ics-hygiene?days=60')).j;
  ok(
    !ih.rows.some(r => r.name === ctx.kit.userName(me)) &&
      ctx.db.t('b5_ics_use').count() === 1 &&
      ctx.db.t('b5_ics_use').all()[0].uses === 1,
    'B5-090 fetched token recorded, not listed as idle',
  );
  const tc = (await G(adm.token, '/api/v1/b5/comms/translation-coverage')).j;
  ok(
    tc.keys > 5 && tc.coveragePct >= 0 && tc.coveragePct <= 100,
    'B5-091 coverage computed over the catalogue',
  );
  ctx.db.t('notifications').insert({
    userId: me,
    type: 'test.mail',
    title: 'x',
    body: 'y',
    read: false,
    channels: { email: 'queued' },
    createdAt: now - 3 * 3600000,
  });
  const eb = (await G(adm.token, '/api/v1/b5/comms/email-backlog?limit=60')).j;
  ok(
    eb.rows.find(r => r.type === 'test.mail').queuedOld === 1,
    'B5-092 queued e-mail older than 60 min counted',
  );
  ctx.db.t('notifications').insert({
    userId: me,
    type: 'test.night',
    title: 'n',
    body: 'n',
    read: false,
    channels: {},
    createdAt: Date.UTC(2026, 9, 20, 22, 30),
  });
  const qh2 = (await G(adm.token, '/api/v1/b5/comms/quiet-hours?days=90')).j;
  ok(
    qh2.rows.some(r => r.type === 'test.night' && r.night === 1),
    'B5-093 01:30 Nairobi message counted as night',
  );
  // ---------- platform ----------
  for (let i = 0; i < 3; i++)
    ctx.db
      .t('jobs')
      .insert({ name: 'email', payload: {}, status: 'dead', attempts: 5, runAt: now, key: null });
  await auto('job-failure-watch').run(true);
  ok(
    ctx.db
      .t('b3_alerts')
      .all()
      .filter(a => a.kind === 'jobs.failing').length === 1,
    'B5-099 one alert for three dead jobs',
  );
  await auto('job-failure-watch').run(true);
  ok(
    ctx.db
      .t('b3_alerts')
      .all()
      .filter(a => a.kind === 'jobs.failing').length === 1,
    'B5-099 not repeated',
  );
  const ts = (await G(adm.token, '/api/v1/b5/platform/table-sizes')).j;
  ok(
    ts.rows.length >= 10 && ts.rows.every((r, i) => i === 0 || ts.rows[i - 1].kb >= r.kb),
    'B5-095 tables sorted by size',
  );
  ok((await G(adm.token, '/api/v1/b5/platform/resources')).j.rows.length >= 4, 'B5-097 resources');
  ok((await G(adm.token, '/api/v1/b5/platform/disk-areas')).j.totalMb >= 0, 'B5-098 disk areas');
  const pc = (await G(adm.token, '/api/v1/b5/platform/portal-circuit')).j;
  ok(pc.state === 'closed', 'B5-094 closed when quiet');
  for (let i = 0; i < 3; i++) ctx.bus.emit('integration.portal_down', {});
  ok(
    (await G(adm.token, '/api/v1/b5/platform/portal-circuit')).j.state === 'open',
    'B5-094 opens after 3 failures',
  );
  await G(adm.token, '/api/v1/b5/integration/id-format?studentPattern=(');
  await G(adm.token, '/api/v1/b5/integration/id-format?studentPattern=(');
  const re = (await G(adm.token, '/api/v1/b5/platform/route-errors')).j;
  ok(
    re.rows.some(
      r => r.route.includes('/b5/integration/id-format') && r.e4xx >= 2 && r.top === 'invalid_pattern',
    ),
    'B5-101 repeated 400 recorded against the route with its code',
  );
  const ll = await auto('event-loop-lag-watch').run(true);
  ok(ll.p95 >= 0, 'B5-096 lag measured');
  // ---------- integration ----------
  const portalRequests = [];
  const portalServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      portalRequests.push({
        path: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, duplicate: false }));
    });
  });
  await new Promise(resolve => portalServer.listen(0, '127.0.0.1', resolve));
  portalServer.unref();
  const oldPortalUrl = process.env.LC_PORTAL_URL;
  const oldPortalKey = process.env.LC_PORTAL_KEY;
  const portalKey = 'test-portal-key-with-at-least-24-chars';
  process.env.LC_PORTAL_URL = `http://127.0.0.1:${portalServer.address().port}/api/sync/live`;
  process.env.LC_PORTAL_KEY = portalKey;
  const pv = (await G(adm.token, `/api/v1/b5/integration/passback/preview?cohortId=${CO}`)).j;
  ok(
    pv.changed === pv.total && pv.total > 0 && /^[0-9a-f]{64}$/.test(pv.checksum),
    'B5-102 first preview: everyone changed',
  );
  const cm = await call(adm.token, 'POST', `/api/v1/b5/integration/passback/commit?cohortId=${CO}`, {});
  ok(
    cm.s === 200 && cm.j.checksum === pv.checksum && cm.j.delivered === true,
    'B5-102 sends changed rows before storing the snapshot',
  );
  const gradeWrite = portalRequests[0];
  ok(
    gradeWrite.path === '/api/sync/live/results' &&
      gradeWrite.headers['x-portal-key'] === portalKey &&
      gradeWrite.headers['x-change-id'] === JSON.parse(gradeWrite.body).eventId &&
      gradeWrite.headers['x-signature'] ===
        crypto.createHmac('sha256', portalKey).update(gradeWrite.headers['x-timestamp'] + '.' + gradeWrite.body).digest('hex'),
    'B5-102 sends a timestamped signed portal request',
  );
  ok(
    (await G(adm.token, `/api/v1/b5/integration/passback/preview?cohortId=${CO}`)).j.changed === 0,
    'B5-102 nothing changed after commit',
  );
  const aT = ctx.db.t('attendance').find(a => a.sessionId === lastIct && a.userId === u3);
  ctx.db.t('attendance').update(aT.id, {
    technicalStatus: aT.technicalStatus === 'absent' ? 'present' : 'absent',
    officialStatus: aT.officialStatus === 'absent' ? 'present' : 'absent',
  });
  ok(
    (await G(adm.token, `/api/v1/b5/integration/passback/preview?cohortId=${CO}`)).j.changed === 1,
    'B5-102 exactly the one edited student reported',
  );
  const b1 = (await G(adm.token, '/api/v1/b5/integration/attendance-batch?limit=5')).j;
  ok(b1.count === 5 && /^b5b_/.test(b1.batchId), 'B5-103 batch of 5 built');
  const c1 = await call(adm.token, 'POST', '/api/v1/b5/integration/attendance-batch/deliver', {
    limit: 5,
  });
  ok(c1.j.committed && c1.j.delivered && c1.j.count === 5, 'B5-103 batch delivered without asking for an id');
  const attendanceWrite = portalRequests[1];
  ok(
    attendanceWrite.path === '/api/sync/live/attendance-batch' &&
      attendanceWrite.headers['x-change-id'] === JSON.parse(attendanceWrite.body).eventId &&
      JSON.parse(attendanceWrite.body).count === 5,
    'B5-103 sends the attendance envelope to the portal',
  );
  const c2 = await call(adm.token, 'POST', '/api/v1/b5/integration/attendance-batch/commit', {
    batchId: b1.batchId,
  });
  ok(
    c2.j.alreadyCommitted && ctx.db.t('b5_att_exported').count() === 5,
    'B5-103 second commit changes nothing',
  );
  const b2 = (await G(adm.token, '/api/v1/b5/integration/attendance-batch?limit=5')).j;
  ok(
    b2.items.every(i => !b1.items.some(j => j.attendanceId === i.attendanceId)),
    'B5-103 next batch holds different rows',
  );
  portalServer.close();
  if (oldPortalUrl === undefined) delete process.env.LC_PORTAL_URL;
  else process.env.LC_PORTAL_URL = oldPortalUrl;
  if (oldPortalKey === undefined) delete process.env.LC_PORTAL_KEY;
  else process.env.LC_PORTAL_KEY = oldPortalKey;
  ctx.db.t('users').insert({ externalId: 'x1', name: 'Bad Id', role: 'student', active: true });
  ok(
    (await G(adm.token, '/api/v1/b5/integration/id-format')).j.rows.some(r => r.externalId === 'x1'),
    'B5-104 malformed id listed',
  );
  ok(
    (await G(adm.token, '/api/v1/b5/integration/id-format?studentPattern=(')).s === 400,
    'B5-104 bad regex is a 400',
  );
  // ---------- assessment ----------
  const lq = ctx.db.t('quizzes').insert({
    sessionId: lastIct,
    title: 'Multi',
    questions: [
      {
        id: 'm1',
        text: 'pick two',
        type: 'multi',
        options: ['a', 'b', 'c', 'd'].map(x => ({ id: x, text: x })),
        correct: ['a', 'b'],
        points: 2,
      },
    ],
    status: 'closed',
  });
  const mkA = (u, pick, score) =>
    ctx.db.t('quiz_attempts').insert({
      quizId: lq.id,
      sessionId: lastIct,
      userId: u,
      startedAt: now - 60000,
      answers: { m1: pick },
      submittedAt: now - 1000,
      score,
      max: 2,
    });
  mkA(me, ['a'], 0);
  mkA(u2, ['a', 'c'], 0);
  mkA(u3, ['a', 'b'], 2);
  const pcr = (await G(tr.token, `/api/v1/b5/assessment/partial-credit?quizId=${lq.id}`)).j;
  const by = Object.fromEntries(pcr.rows.map(r => [r.name, r]));
  ok(
    by[ctx.kit.userName(me)].gain === 1 &&
      by[ctx.kit.userName(u2)].gain === 0 &&
      by[ctx.kit.userName(u3)].gain === 0 &&
      pcr.studentsGaining === 1,
    'B5-106 partial credit: 1 of 2 correct, 1 right + 1 wrong, full',
  );
  ok(
    (await G(tr.token, `/api/v1/b5/assessment/partial-credit?quizId=${ids.quizzes[0]}`)).j.multiQuestions ===
      0,
    'B5-106 single-answer quiz explained',
  );
  ok(
    (await G(tr2.token, `/api/v1/b5/assessment/partial-credit?quizId=${lq.id}`)).s === 403,
    'B5-106 other trainer refused',
  );
  const db = (await G(tr.token, `/api/v1/b5/assessment/difficulty-band?cohortId=${CO}`)).j;
  ok(
    db.rows.length >= 1 &&
      db.rows.every(r => (r.mean > 85 ? 'too easy' : r.mean < 55 ? 'too hard' : 'in band') === r.verdict),
    'B5-107 verdict follows the band',
  );
  const rq = ctx.db.t('quizzes').insert({
    sessionId: lastIct,
    title: 'Fast',
    questions: Array.from({ length: 6 }, (_, j) => ({
      id: 'f' + j,
      text: 'q',
      type: 'single',
      options: ['a', 'b', 'c', 'd'].map(x => ({ id: x, text: x })),
      correct: ['a'],
      points: 1,
    })),
    status: 'closed',
  });
  ctx.db.t('quiz_attempts').insert({
    quizId: rq.id,
    sessionId: lastIct,
    userId: me,
    startedAt: now - 10000,
    answers: Object.fromEntries(Array.from({ length: 6 }, (_, j) => ['f' + j, ['b']])),
    submittedAt: now,
    score: 0,
    max: 6,
  });
  const rg = (await G(tr.token, `/api/v1/b5/assessment/rapid-guess?cohortId=${CO}`)).j;
  ok(
    rg.rows.some(r => r.quiz === 'Fast' && r.secPerQ < 2),
    'B5-108 10 s for 6 questions at 0% flagged',
  );
  const sl = (await G(tr.token, `/api/v1/b5/assessment/straight-lining?cohortId=${CO}`)).j;
  ok(
    sl.rows.some(r => r.quiz === 'Fast' && r.position === 2 && r.share === 100),
    'B5-109 always option 2 flagged at 100%',
  );
  const rt = (await G(tr.token, `/api/v1/b5/assessment/retake-candidates?cohortId=${CO}&pass=50`)).j;
  ok(
    rt.rows.length >= 1 &&
      rt.rows.every(r => r.total === r.below + r.missing || r.total <= r.below + r.missing),
    'B5-110 retake group sizes consistent',
  );
  const cv = (await G(tr.token, `/api/v1/b5/assessment/curve?quizId=${ids.quizzes[0]}&target=90&pass=50`)).j;
  ok(
    Math.abs(cv.shiftApplied) <= 15 &&
      (cv.capped ? Math.abs(cv.shiftApplied) === 15 : true) &&
      cv.meanAfter <= 100 &&
      cv.meanAfter >= 0,
    'B5-111 shift capped at 15 points',
  );
  const tt = (await G(tr.token, `/api/v1/b5/assessment/time-on-task?cohortId=${CO}`)).j;
  ok(
    tt.rows.length >= 1 && tt.rows.every(r => r.p25 <= r.median && r.median <= r.p75),
    'B5-112 quartiles ordered',
  );
  ok(
    (await G(tr.token, `/api/v1/b5/assessment/poll-quiz?cohortId=${CO}`)).s === 200,
    'B5-113 poll vs quiz answers',
  );
  // ---------- reports ----------
  const gr = (await G(tr.token, `/api/v1/b5/reports/attendance-grid?cohortId=${CO}`)).j;
  ok(gr.rows.length > 0 && gr.weeks.length >= 2, 'B5-114 grid has students and weeks');
  const csv = await call(tr.token, 'GET', `/api/v1/b5/reports/attendance-grid/csv?cohortId=${CO}`);
  ok(
    csv.s === 200 &&
      String(csv.j).split('\n')[0].startsWith('Student,') &&
      String(csv.j).split('\n').length === gr.rows.length + 1,
    'B5-114 CSV header and one line per student',
  );
  ctx.db.t('users').update(me, { name: '=HYPERLINK("x")' });
  const csv2 = await call(tr.token, 'GET', `/api/v1/b5/reports/attendance-grid/csv?cohortId=${CO}`);
  ok(
    String(csv2.j).includes('"\'=HYPERLINK') || String(csv2.j).includes("'=HYPERLINK"),
    'B5-114 formula cell neutralised',
  );
  ctx.db.t('users').update(me, { name: 'Student 1' });
  const th = (await G(adm.token, '/api/v1/b5/reports/trainer-hours?days=60')).j;
  const endedMs = ctx.kit
    .sessionsWhere(s => s.status === 'ended' && s.plannedStart >= now - 60 * DAY)
    .reduce(
      (a, s) =>
        a + (s.actualStart && s.actualEnd ? s.actualEnd - s.actualStart : s.plannedEnd - s.plannedStart),
      0,
    );
  ok(
    Math.abs(th.totalHours - Math.round(endedMs / 360000) / 10) < 0.3,
    `B5-115 total hours ${th.totalHours} ≈ ${Math.round(endedMs / 360000) / 10}`,
  );
  const fth = (await G(tr.token, '/api/v1/b5/reports/feedback-themes')).j;
  const comments = ctx.db
    .t('feedback')
    .all()
    .filter(
      f =>
        f.comment &&
        ctx.db.t('classes').get(ctx.db.t('sessions').get(f.sessionId)?.classId)?.leadId ===
          ctx.kit.leadIdOf(sLast),
    )
    .map(f => f.comment.toLowerCase());
  const fastN = comments.filter(c => /(^|[^a-z])(too fast|fast|haraka|rushed)([^a-z]|$)/.test(c)).length;
  ok(
    fth.rows.find(r => r.theme === 'pace: too fast').count === fastN && fastN > 0,
    `B5-116 "too fast" count ${fastN}`,
  );
  const ef = (await G(tr.token, '/api/v1/b5/reports/enrolment-funnel')).j;
  const fr = ef.rows.find(r => r.cohortId === CO);
  ok(
    fr && fr.enrolled >= fr.attended1 && fr.attended1 >= fr.half && fr.half >= fr.eighty,
    'B5-117 funnel narrows',
  );
  const ph = (await G(adm.token, '/api/v1/b5/reports/participant-hours?days=30')).j;
  let phRaw = 0;
  for (const s of ctx.kit.endedSessions({ since: now - 30 * DAY }))
    for (const a of ctx.kit.attendanceOf(s.id)) phRaw += (a.computed?.attendedMs || 0) / 3600000;
  ok(
    Math.abs(ph.totalParticipantHours - Math.round(phRaw * 10) / 10) < 0.6,
    'B5-118 participant-hours equal raw sum',
  );
  const m1 = (await G(adm.token, '/api/v1/b5/reports/dataset-manifest')).j,
    m2 = (await G(adm.token, '/api/v1/b5/reports/dataset-manifest')).j;
  ok(
    m1.manifestSha256 === m2.manifestSha256 && m1.tables >= 20,
    'B5-119 manifest hash is stable across reads',
  );
  ctx.db.t('kv').insert({ id: 'b5-test-change', v: 1 });
  ok(
    (await G(adm.token, '/api/v1/b5/reports/dataset-manifest')).j.manifestSha256 !== m1.manifestSha256,
    'B5-119 manifest changes when data changes',
  );
}
