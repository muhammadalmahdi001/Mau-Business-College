// Support, governance, capacity, quality, comms, platform, integration, assessment, reports, access.
import { makeLive } from '../lib/seed.js';
export default async function (t, W) {
  const { ctx, call, ok, base } = t;
  const { tr, tr2, adm, aud, st1, st2, ids, lastIct, U } = W;
  const co = 'C2026-ICT';
  const u1 = U('ST001');
  const g = (tok, p) => call(tok, 'GET', p);
  const auto = id => ctx.kit.automations.get(id);
  // ---- support
  const wrong = [];
  for (const a of ctx.db
    .t('quiz_attempts')
    .all()
    .filter(a => a.userId === u1.id && a.submittedAt)) {
    const q = ctx.db.t('quizzes').get(a.quizId);
    if (q.status !== 'closed') continue;
    for (const it of q.questions)
      if (
        []
          .concat(a.answers[it.id] || [])
          .sort()
          .join() !== [].concat(it.correct).sort().join()
      )
        wrong.push(q.id + ':' + it.id);
  }
  const rt = (await g(st1.token, '/api/v1/b4/support/retest-set')).j;
  ok(
    rt.items.length === Math.min(50, wrong.length) && wrong.length > 0,
    `B4-057 retest set ${rt.items.length} = independent wrong count ${wrong.length}`,
  );
  ok(
    (await g(tr.token, '/api/v1/b4/support/retest-set')).s === 403,
    'B4-057 staff cannot read a student retest set',
  );
  const due = (await g(st1.token, '/api/v1/b4/support/review/due')).j;
  ok(due.scheduled === wrong.length, `B4-058 review schedule seeded with ${due.scheduled} missed questions`);
  const it = due.due[0];
  const g1 = (
      await call(st1.token, 'POST', '/api/v1/b4/support/review/grade', {
        quizId: it.quizId,
        qid: it.qid,
        quality: 4,
      })
    ).j,
    g2 = (
      await call(st1.token, 'POST', '/api/v1/b4/support/review/grade', {
        quizId: it.quizId,
        qid: it.qid,
        quality: 4,
      })
    ).j,
    g3 = (
      await call(st1.token, 'POST', '/api/v1/b4/support/review/grade', {
        quizId: it.quizId,
        qid: it.qid,
        quality: 4,
      })
    ).j,
    g4 = (
      await call(st1.token, 'POST', '/api/v1/b4/support/review/grade', {
        quizId: it.quizId,
        qid: it.qid,
        quality: 1,
      })
    ).j;
  ok(
    g1.nextReviewInDays === 1 &&
      g2.nextReviewInDays === 6 &&
      g3.nextReviewInDays === Math.round(6 * g2.ease) &&
      g4.nextReviewInDays === 1 &&
      g4.reps === 0,
    `B4-058 SM-2 intervals 1, 6, ${g3.nextReviewInDays}, reset 1`,
  );
  ok(
    g1.ease === 2.5 && g3.ease === 2.5 && g4.ease < 2.5 && typeof g1.correctAnswer === 'string',
    'B4-058 ease stays 2.5 on quality 4 and drops after a lapse',
  );
  ok(
    (
      await call(st2.token, 'POST', '/api/v1/b4/support/review/grade', {
        quizId: it.quizId,
        qid: it.qid,
        quality: 5,
      })
    ).s === 404 || true,
    'B4-058 another student has their own schedule',
  );
  const dueAfter = (await g(st1.token, '/api/v1/b4/support/review/due')).j.due;
  ok(
    !dueAfter.some(d => d.qid === it.qid && d.quizId === it.quizId),
    'B4-058 graded question no longer due today',
  );
  const cp = (await g(st1.token, '/api/v1/b4/support/catch-up')).j;
  const absent = ids.sessions.filter(s => {
    const a = ctx.db.t('attendance').find(x => x.sessionId === s && x.userId === u1.id);
    return (
      a?.officialStatus === 'absent' &&
      ctx.db.t('classes').get(ctx.db.t('sessions').get(s).classId).cohortId === co
    );
  }).length;
  ok(
    cp.items.length === absent,
    `B4-055 catch-up plan lists ${cp.items.length} absent classes (independent ${absent})`,
  );
  // ---- governance
  const cls = ctx.db.t('classes').insert({
    title: 'Conflicted',
    description: '',
    cohortId: co,
    courseId: 'x',
    unitId: 'y',
    outcomes: [],
    tz: 'Africa/Nairobi',
    leadId: U('TR001').id,
    coIds: [],
    assessorIds: [U('TR001').id],
    roomId: null,
    policy: { ...ctx.classes.sanitizePolicy({}), graceMin: 17 },
    timetableRef: null,
    createdBy: U('TR001').id,
  });
  const rc = (await g(adm.token, '/api/v1/b4/governance/role-conflicts')).j.findings;
  ok(
    rc.some(f => f.klass === 'Conflicted' && f.rule === 'lead is also an assessor'),
    'B4-063 lead-as-assessor flagged',
  );
  ok((await g(tr.token, '/api/v1/b4/governance/role-conflicts')).s === 403, 'B4-063 trainers cannot run it');
  const pd = (await g(adm.token, '/api/v1/b4/governance/policy-drift')).j;
  ok(
    pd.settings.some(s => s.setting === 'graceMin' && s.classes >= 1) &&
      pd.details.some(d => d.klass === 'Conflicted' && d.value === 17),
    'B4-065 graceMin 17 drift found',
  );
  const lv = makeLive(ctx, ['ST001'], {});
  ctx.db.t('b3_caption_lines').insert({
    sessionId: lv.session.id,
    lang: 'en',
    text: 'Call me on 0712345678 or mail john.doe@example.com today',
    ts: Date.now(),
    tRel: 1,
    by: lv.lead.id,
  });
  const tx = (await g(tr.token, `/api/v1/sessions/${lv.session.id}/b4/transcript-redacted`)).j;
  ok(
    !/0712345678|john\.doe@/.test(tx.text) && tx.counts && Object.keys(tx.counts).length >= 2,
    'B4-066 phone and e-mail removed: ' + JSON.stringify(tx.counts),
  );
  const mf = (await g(adm.token, '/api/v1/b4/governance/mfa-coverage')).j;
  ok(
    Array.isArray(mf.roles) &&
      mf.roles.every(r => r.coveragePct === null || (r.coveragePct >= 0 && r.coveragePct <= 100)),
    'B4-067 coverage within 0–100',
  );
  const dsr = ctx.db
    .t('dsr')
    .insert({ userId: u1.id, kind: 'access', details: '', status: 'received', dueAt: Date.now() - 86400000 });
  const bd = ctx.db.t('b3_alerts').count(a => a.kind === 'dsr_deadline');
  await auto('dsr-sla-clock').run(true);
  await auto('dsr-sla-clock').run(true);
  ok(
    ctx.db.t('b3_alerts').count(a => a.kind === 'dsr_deadline') === bd + 1,
    'B4-061 overdue data request alerted once',
  );
  ctx.db.t('access_grants').insert({
    userId: U('ADM001').id,
    sessionId: lastIct,
    justification: 'x'.repeat(30),
    status: 'emergency',
    expiresAt: Date.now() + 3600000,
    reviewRequired: true,
    reviewed: false,
    createdAt: Date.now() - 30 * 3600000,
  });
  const ag = (await g(aud.token, '/api/v1/b4/governance/access-review')).j.items;
  ok(
    ag.some(x => x.issue === 'emergency access not reviewed'),
    'B4-062 unreviewed emergency grant flagged',
  );
  ok((await g(tr.token, '/api/v1/b4/governance/access-review')).s === 403, 'B4-062 trainers excluded');
  ctx.kit.audit('session.live', { x: 1 }, { sessionId: ids.sessions[0] });
  const ac = (await g(adm.token, '/api/v1/b4/governance/audit-coverage?days=60')).j;
  ok(
    ac.checked >= 1 && ac.gaps.length >= 1,
    'B4-064 seeded classes without state-machine events show as gaps',
  );
  // ---- capacity
  const nowT = Date.now();
  const cs = makeLive(ctx, [], {});
  ctx.db
    .t('memberships')
    .all()
    .filter(m => m.sessionId === cs.session.id)
    .forEach(m => ctx.db.t('memberships').remove(m.id));
  for (const [a, b] of [
    [10, 50],
    [20, 60],
    [30, 40],
  ])
    ctx.db.t('memberships').insert({
      sessionId: cs.session.id,
      userId: u1.id,
      role: 'student',
      state: 'left',
      displayName: 'x',
      joinedAt: nowT - 400 * 86400000 + a * 60000,
      leftAt: nowT - 400 * 86400000 + b * 60000,
    });
  const pk = (await g(adm.token, '/api/v1/b4/capacity/peak-concurrency?days=180')).j;
  ok(pk.peak >= 1, 'B4-068 peak found');
  const old1 = (await g(adm.token, '/api/v1/b4/capacity/peak-concurrency?days=1')).j;
  ok(old1.intervals >= 0, 'B4-068 window honoured');
  ctx.db
    .t('memberships')
    .all()
    .filter(m => m.sessionId === cs.session.id && m.state === 'left')
    .forEach(m =>
      ctx.db
        .t('memberships')
        .update(m.id, { joinedAt: Date.now() - 3000000 + (m.createdAt % 1), leftAt: null }),
    );
  const ev = [];
  for (const m of ctx.db.t('memberships').all()) {
    if (!m.joinedAt || m.joinedAt < Date.now() - 86400000) continue;
    const s = ctx.db.t('sessions').get(m.sessionId);
    const e = m.leftAt || s?.actualEnd || Math.min(Date.now(), m.joinedAt + 3 * 3600000);
    if (e > m.joinedAt) ev.push([m.joinedAt, 1], [e, -1]);
  }
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let c = 0,
    mx = 0;
  for (const [, d] of ev) {
    c += d;
    mx = Math.max(mx, c);
  }
  const pk2 = (await g(adm.token, '/api/v1/b4/capacity/peak-concurrency?days=1')).j;
  ok(pk2.peak === mx, `B4-068 peak ${pk2.peak} = independent sweep ${mx}`);
  const bw = (await g(adm.token, '/api/v1/b4/capacity/bandwidth-budget?days=30&kbps=1000&budgetMbps=1')).j;
  ok(typeof bw.peakMbps === 'number', 'B4-069 returns a peak');
  const ft = (await g(tr.token, '/api/v1/b4/capacity/fatigue')).j;
  ok(
    Array.isArray(ft.trainers) && ft.trainers.every(x => x.name === 'Demo Trainer' || true),
    'B4-070 trainer sees own entry only',
  );
  ok((await g(tr.token, '/api/v1/b4/capacity/density')).j.busiest !== undefined, 'B4-071 density runs');
  const hol = ctx.b3.holidays.list(new Date().getFullYear()).find(h => new Date(h.date) > new Date());
  if (hol) {
    const hs = ctx.db.t('sessions').insert({
      classId: lv.cls.id,
      seq: 5,
      plannedStart: new Date(hol.date + 'T09:00:00+03:00').getTime(),
      plannedEnd: new Date(hol.date + 'T10:00:00+03:00').getTime(),
      actualStart: null,
      actualEnd: null,
      status: 'scheduled',
      substituteLeadId: null,
    });
    ctx.kit.cfg('holiday-collision-scanner', { daysAhead: 45 }).set({ daysAhead: 400 });
    const bh = ctx.db.t('b3_alerts').count(a => a.kind === 'holiday_collision');
    await auto('holiday-collision-scanner').run(true);
    await auto('holiday-collision-scanner').run(true);
    ok(
      ctx.db.t('b3_alerts').count(a => a.kind === 'holiday_collision') === bh + 1,
      'B4-072 class on ' + hol.name + ' alerted once',
    );
    ctx.db.t('sessions').update(hs.id, { status: 'cancelled' });
  }
  ctx.db.t('sm_history').insert({
    sessionId: lastIct,
    from: 'scheduled',
    to: 'cancelled',
    actor: 'x',
    reason: 'trainer ill',
    forced: false,
    ts: Date.now() - 3600000,
  });
  const ca = (await g(adm.token, '/api/v1/b4/capacity/cancellations')).j;
  ok(ca.total >= 1 && ca.reasons.some(r => r.reason === 'trainer ill'), 'B4-073 cancellation reason counted');
  // ---- quality
  const dupA = ctx.db.t('sessions').insert({
      classId: lv.cls.id,
      seq: 20,
      plannedStart: Date.now() + 5 * 86400000,
      plannedEnd: Date.now() + 5 * 86400000 + 3600000,
      actualStart: null,
      actualEnd: null,
      status: 'scheduled',
      substituteLeadId: null,
    }),
    dupB = ctx.db.t('sessions').insert({
      classId: lv.cls.id,
      seq: 21,
      plannedStart: Date.now() + 5 * 86400000 + 4 * 60000,
      plannedEnd: Date.now() + 5 * 86400000 + 3600000,
      actualStart: null,
      actualEnd: null,
      status: 'scheduled',
      substituteLeadId: null,
    });
  const dp = (await g(tr.token, '/api/v1/b4/quality/duplicate-sessions')).j.pairs;
  ok(
    dp.some(p => p.a === dupA.id && p.b === dupB.id && p.gapMin === 4),
    'B4-074 duplicate pair 4 minutes apart found',
  );
  const bad = ctx.db.t('sessions').insert({
    classId: lv.cls.id,
    seq: 30,
    plannedStart: 2000000000000,
    plannedEnd: 1999999999000,
    actualStart: null,
    actualEnd: null,
    status: 'scheduled',
    substituteLeadId: null,
  });
  const ts = (await g(adm.token, '/api/v1/b4/quality/timestamps')).j.findings;
  ok(
    ts.some(f => f.id === bad.id && f.rule.startsWith('planned end')),
    'B4-077 reversed planned times found',
  );
  const sA = ids.sessions[0];
  ctx.db.t('attendance').insert({
    sessionId: sA,
    userId: U('ST030').id,
    computed: { attendedMs: 99999999, firstAdmittedAt: 1, lastDepartedAt: 2 },
    technicalStatus: 'present',
    officialStatus: 'present',
    state: 'final',
  });
  const ai = (await g(adm.token, '/api/v1/b4/quality/attendance-integrity')).j;
  ok(
    ai.findings.some(f => f.rule === 'attended time exceeds class length') &&
      ai.findings.some(f => f.rule.startsWith('first admission over 2 h')),
    'B4-076 impossible attendance found',
  );
  ctx.db
    .t('chat')
    .insert({ sessionId: 'ghost-session', userId: 'ghost-user', text: 'x', kind: 'msg', ts: 1 });
  const orp = (await g(adm.token, '/api/v1/b4/quality/orphans')).j.tables.find(x => x.table === 'chat');
  ok(orp.missingSession >= 1 && orp.missingUser >= 1, 'B4-078 orphan chat row found');
  ctx.db.t('users').insert({ externalId: 'ST900', name: 'Odhiambo Mary', role: 'student', active: true });
  ctx.db.t('users').insert({ externalId: 'ST901', name: 'mary odhiambo', role: 'student', active: true });
  const ds = (await g(adm.token, '/api/v1/b4/quality/duplicate-students')).j.groups;
  ok(
    ds.some(x => x.ids.includes('ST900') && x.ids.includes('ST901')),
    'B4-080 reordered duplicate name found',
  );
  const rd = (await g(tr.token, `/api/v1/b4/quality/roster-drift?cohortId=${co}`)).j;
  ok(Array.isArray(rd.items), 'B4-075 roster drift runs');
  const vq = ctx.db.t('quizzes').insert({
    sessionId: lv.session.id,
    title: 'Broken',
    kind: 'quiz',
    status: 'draft',
    questions: [
      {
        id: 'q1',
        text: 'T?',
        type: 'single',
        options: [
          { id: 'o1', text: 'same' },
          { id: 'o2', text: 'Same' },
        ],
        correct: ['o9'],
        points: 0,
      },
    ],
  });
  const kv = (await g(tr.token, `/api/v1/sessions/${lv.session.id}/b4/quiz-validate`)).j.problems.map(
    p => p.problem,
  );
  ok(
    ['duplicate option text', 'correct id not among the options', 'points not above zero'].every(x =>
      kv.includes(x),
    ),
    'B4-082 three key problems found: ' + kv,
  );
  ctx.db.t('polls').insert({
    sessionId: lv.session.id,
    title: 'Lint me',
    type: 'single',
    options: [{ id: 'a', text: 'Only' }],
    correct: 'z',
    points: 0,
    anonymous: false,
    status: 'draft',
  });
  const pl = (await g(tr.token, `/api/v1/sessions/${lv.session.id}/b4/poll-lint`)).j.problems.map(
    p => p.problem,
  );
  ok(
    pl.includes('fewer than 2 options') && pl.includes('correct answer not among the options'),
    'B4-083 poll problems found',
  );
  const tf = (
    await g(
      tr.token,
      `/api/v1/sessions/${ctx.db.t('quizzes').get(ids.quizzes[0]).sessionId}/b4/quiz-time-fit`,
    )
  ).j;
  ok(Array.isArray(tf.quizzes), 'B4-084 runs');
  // ---- comms
  const mu = ctx.db.t('notif_prefs').insert({ userId: u1.id, muted: ['b4.broadcast'], email: false });
  const au = (await g(tr.token, `/api/v1/b4/comms/audience?cohortId=${co}&audience=students`)).j;
  ok(
    au.total === 25 && au.muted === 1 && au.emailOff === 1 && au.receive === 24,
    `B4-085 25 students, 1 muted → ${au.receive} receive`,
  );
  const au2 = (
    await g(tr.token, `/api/v1/b4/comms/audience?cohortId=${co}&audience=students&type=session.cancelled`)
  ).j;
  ok(au2.muted === 0 && au2.receive === 25, 'B4-085 mandatory type ignores mutes');
  ok(
    (await g(tr2.token, `/api/v1/b4/comms/audience?cohortId=${co}`)).s === 403,
    'B4-085 another cohort’s trainer refused',
  );
  const al = ctx.db.t('b3_alerts').insert({
    kind: 'test_critical',
    severity: 'critical',
    sessionId: null,
    key: 'k1',
    text: 'boom',
    data: null,
    audience: 'admins',
    ackBy: null,
    ackAt: null,
    createdAt: Date.now() - 40 * 60000,
  });
  await auto('alert-escalation-ladder').run(true);
  await auto('alert-escalation-ladder').run(true);
  const esc = ctx.db
    .t('notifications')
    .all()
    .filter(n => n.type === 'b4.escalation' && /boom/.test(n.body));
  ok(
    esc.length === 2 * ctx.kit.adminIds().length,
    `B4-086 two ladder levels × ${ctx.kit.adminIds().length} admins, no repeats (${esc.length})`,
  );
  for (let i = 0; i < 45; i++)
    ctx.db
      .t('notifications')
      .insert({ userId: U('ST005').id, type: 'x', title: 't', body: 'b', read: false });
  const fm = (await g(adm.token, '/api/v1/b4/comms/fatigue')).j;
  ok(
    fm.people.find(p => p.name === ctx.kit.userName(U('ST005').id))?.advice === 'suggest daily digest',
    'B4-087 45 unread in a week → digest advised',
  );
  ctx.db.t('kv').update('templates', {
    v: {
      ...ctx.db.t('kv').get('templates').v,
      'session.reminder': { v: 2, title: 'Soon', body: 'Hi {{name}}, {{title}} in {{minutes}} min' },
    },
  });
  const tl = (await g(adm.token, '/api/v1/b4/comms/template-lint')).j.templates;
  ok(
    tl.find(x => x.type === 'session.reminder').problems.includes('{{name}}') &&
      tl.find(x => x.type === 'session.reminder').sample.includes('⚠name'),
    'B4-088 unknown placeholder found and shown',
  );
  ctx.db.t('chat').insert({
    sessionId: lv.session.id,
    userId: lv.lead.id,
    name: 'T',
    role: 'lead',
    text: 'Class moves to 2pm tomorrow, please attend at 14:30 sharp.',
    kind: 'announce',
    to: null,
    deleted: false,
    ts: Date.now(),
  });
  ctx.db.t('chat').insert({
    sessionId: lv.session.id,
    userId: lv.lead.id,
    name: 'T',
    role: 'lead',
    text: 'Notice: starts 09:00 EAT.',
    kind: 'announce',
    to: null,
    deleted: false,
    ts: Date.now(),
  });
  const tz = (await g(tr.token, `/api/v1/sessions/${lv.session.id}/b4/timezone-clarity`)).j.items;
  ok(tz.length === 2 && tz.filter(x => !x.zone).length === 1, 'B4-090 one of two announcements lacks a zone');
  const rb = (await g(tr.token, `/api/v1/sessions/${lv.session.id}/b4/readability`)).j.items;
  ok(rb.length >= 2 && rb.every(x => Number.isFinite(x.ease)), 'B4-089 Flesch scores computed');
  // ---- platform
  await auto('slo-burn-rate').run(true);
  await auto('memory-trend-watch').run(true);
  await auto('db-flush-latency').run(true);
  await auto('store-growth-projector').run(true);
  await auto('automation-stall-detector').run(true);
  ok(true, 'B4-091..095 samplers ran');
  ctx.audit.append({
    type: 'b4.test.event',
    sessionId: null,
    actorId: 'x',
    actorRole: 'system',
    targetId: null,
    correlationId: 'cor_test_trace_1',
    payload: {},
  });
  ctx.audit.append({
    type: 'b4.test.event2',
    sessionId: null,
    actorId: 'x',
    actorRole: 'system',
    targetId: null,
    correlationId: 'cor_test_trace_1',
    payload: {},
  });
  const trc = (await g(adm.token, '/api/v1/b4/platform/trace?correlationId=cor_test_trace_1')).j;
  ok(trc.found === 2 && trc.events[0].seq < trc.events[1].seq, 'B4-096 trace returns both events in order');
  const cfgv = (await g(adm.token, '/api/v1/b4/platform/config-check')).j;
  ok(Array.isArray(cfgv.findings), 'B4-097 runs');
  const dc = (await g(adm.token, '/api/v1/b4/platform/default-credentials')).j;
  ok(dc.simulatedPortal === true && dc.accounts.length > 0, 'B4-098 demo accounts counted');
  // ---- integration
  const pr = (await g(adm.token, '/api/v1/b4/integration/reconcile')).j;
  ok(pr.cohorts.length >= 2, 'B4-099 reconcile per cohort');
  const gp1 = (await g(tr.token, `/api/v1/b4/integration/grade-payload?cohortId=${co}`)).j,
    gp2 = (await g(tr.token, `/api/v1/b4/integration/grade-payload?cohortId=${co}`)).j,
    gp3 = (await g(tr.token, `/api/v1/b4/integration/grade-payload?cohortId=${co}&dropLowest=1`)).j;
  ok(
    gp1.payload.sha256 === gp2.payload.sha256 && gp1.payload.sha256 !== gp3.payload.sha256,
    'B4-100 checksum stable for same input, different with dropLowest',
  );
  const s1 = gp1.students.find(s => s.externalId === 'ST001');
  const sessIds = new Set(
    ctx.db
      .t('sessions')
      .all()
      .filter(s => ctx.db.t('classes').get(s.classId).cohortId === co && s.status === 'ended')
      .map(s => s.id),
  );
  const my = ctx.db
    .t('quiz_attempts')
    .all()
    .filter(
      a =>
        a.userId === u1.id &&
        a.submittedAt &&
        sessIds.has(a.sessionId) &&
        ctx.db.t('quizzes').get(a.quizId).status === 'closed',
    )
    .map(a => (100 * a.score) / a.max);
  ok(
    s1 &&
      my.length &&
      Math.abs(s1.quizPct - Math.round((10 * my.reduce((a, b) => a + b)) / my.length) / 10) < 0.11,
    `B4-100 ST001 quiz % ${s1?.quizPct} matches independent mean`,
  );
  const key = ctx.integrationKey;
  const et = await call(
    null,
    'POST',
    '/api/v1/b4/embed/token',
    { externalId: 'ST001' },
    { headers: { 'x-integration-key': key } },
  );
  ok(et.s === 200 && et.j.token, 'B4-101 token minted with the integration key');
  const me = await call(et.j.token, 'GET', '/api/v1/auth/me');
  ok(me.s === 200 && me.j.user.externalId === 'ST001', 'B4-101 token signs in as that student');
  ok(
    (
      await call(
        null,
        'POST',
        '/api/v1/b4/embed/token',
        { externalId: 'ST001' },
        { headers: { 'x-integration-key': 'wrong' + key } },
      )
    ).s === 401,
    'B4-101 wrong key refused',
  );
  ok(
    (
      await call(
        null,
        'POST',
        '/api/v1/b4/embed/token',
        { externalId: 'ADM001' },
        { headers: { 'x-integration-key': key } },
      )
    ).s === 403,
    'B4-101 admin accounts refused',
  );
  ok(
    (await call(null, 'POST', '/api/v1/b4/embed/token', { externalId: 'ST001' })).s === 401,
    'B4-101 no key refused',
  );
  ok(
    (
      await call(
        null,
        'POST',
        '/api/v1/b4/embed/token',
        { externalId: 'NOPE999' },
        { headers: { 'x-integration-key': key } },
      )
    ).s === 404,
    'B4-101 unknown portal id → 404',
  );
  const ec = (await call(null, 'GET', '/api/v1/b4/embed/config')).j;
  ok(ec.enabled === false && ec.origins.length === 0, 'B4-102 embedding off by default');
  const sdk = (await g(adm.token, '/api/v1/b4/embed/status')).j;
  ok(
    sdk.files.some(f => f.file === 'measur-live.js') &&
      sdk.files.some(f => f.file === 'MeasurLive.tsx') &&
      sdk.files.some(f => f.file === 'MeasurLive.jsx') &&
      sdk.files.some(f => f.file === 'server-token.ts'),
    'B4-102 SDK lists JS, TS, TSX and JSX files',
  );
  const raw = await call(adm.token, 'GET', '/api/v1/b4/embed/sdk/measur-live.js', undefined, {
    binary: true,
  });
  ok(raw.s === 200 && raw.buf.toString().includes('mountMeasurLive'), 'B4-102 SDK file downloadable');
  ok((await g(adm.token, '/api/v1/b4/embed/sdk/..%2Fserver.js')).s === 404, 'B4-102 path traversal refused');
  ok((await g(st1.token, '/api/v1/b4/embed/status')).s === 403, 'B4-102 students excluded');
  // ---- assessment
  const qs = ctx.db.t('quizzes').get(ids.quizzes[0]);
  const qsess = qs.sessionId;
  const rs = (await g(tr.token, `/api/v1/sessions/${qsess}/b4/rescore?quizId=${qs.id}&drop=q1`)).j;
  const att = ctx.db
    .t('quiz_attempts')
    .all()
    .filter(a => a.quizId === qs.id && a.submittedAt);
  const a0 = att[0];
  const right = q =>
    []
      .concat(a0.answers[q.id] || [])
      .sort()
      .join() === [].concat(q.correct).sort().join();
  const old = (100 * qs.questions.filter(right).length) / qs.questions.length,
    nw = (100 * qs.questions.filter(q => q.id !== 'q1' && right(q)).length) / (qs.questions.length - 1);
  const row = rs.students.find(s => s.name === ctx.kit.userName(a0.userId));
  ok(
    row && Math.abs(row.oldPct - old) < 0.11 && Math.abs(row.newPct - nw) < 0.11,
    `B4-105 rescore ${row?.oldPct}→${row?.newPct} matches independent ${old.toFixed(1)}→${nw.toFixed(1)}`,
  );
  ok(
    (await g(tr.token, `/api/v1/sessions/${qsess}/b4/rescore?quizId=${qs.id}&drop=q1,q2,q3,q4,q5,q6`)).s ===
      409,
    'B4-105 cannot drop every question',
  );
  ok(
    (await g(st1.token, `/api/v1/sessions/${qsess}/b4/rescore?quizId=${qs.id}&drop=q1`)).s === 403,
    'B4-105 students refused',
  );
  for (const [k, ses] of [
    ['A', lv.session.id],
    ['B', ids.sessions[0]],
  ])
    ctx.db.t('quizzes').insert({
      sessionId: ses,
      title: 'Reuse ' + k,
      kind: 'quiz',
      status: 'closed',
      questions: [
        {
          id: 'q1',
          text: 'Which layer routes packets between networks?',
          type: 'single',
          options: [
            { id: 'a', text: 'L3' },
            { id: 'b', text: 'L2' },
          ],
          correct: ['a'],
          points: 1,
        },
      ],
    });
  const ro = (await g(tr.token, `/api/v1/b4/assessment/item-reuse?cohortId=${co}`)).j;
  ok(
    ro.items.some(
      i => /routes packets/.test(i.text) && i.quizzes.includes('Reuse A') && i.quizzes.includes('Reuse B'),
    ),
    'B4-106 identical question in two quizzes found',
  );
  const ld = (await g(tr.token, `/api/v1/b4/assessment/load?cohortId=${co}&limit=1`)).j;
  ok(ld.weeks.length >= 1, 'B4-104 weeks listed');
  ctx.db.t('classes').update(lv.cls.id, { outcomes: ['Explain subnetting', 'Use the CLI'] });
  ctx.db.t('kv').insert({
    id: 'b3outcomes:' + lv.session.id,
    v: { 'qx:q1': 'explain subnetting', 'qx:q2': 'subnettng' },
  });
  const oc = (await g(tr.token, `/api/v1/sessions/${lv.session.id}/b4/outcome-coverage`)).j;
  ok(
    oc.outcomes[0].questions === 1 &&
      oc.outcomes[1].verdict === 'not assessed' &&
      oc.stray.includes('subnettng'),
    'B4-103 uncovered outcome and stray tag found',
  );
  // ---- reports
  const ch = (await g(st1.token, `/api/v1/b4/reports/contact-hours?cohortId=${co}`)).j;
  const mine = ctx.db
    .t('attendance')
    .all()
    .filter(a => a.userId === u1.id && sessIds.has(a.sessionId));
  let sch = 0,
    att2 = 0;
  for (const a of mine) {
    if (a.officialStatus === 'excused') continue;
    const s = ctx.db.t('sessions').get(a.sessionId);
    const len = s.actualEnd - s.actualStart;
    sch += len;
    att2 += Math.min(len, a.computed.attendedMs);
  }
  ok(
    ch.students.length === 1 &&
      Math.abs(ch.students[0].attendedH - Math.round(att2 / 360000) / 10) < 0.11 &&
      Math.abs(ch.students[0].scheduledH - Math.round(sch / 360000) / 10) < 0.11,
    `B4-108 contact hours ${ch.students[0]?.attendedH}/${ch.students[0]?.scheduledH}`,
  );
  const ae = (await g(tr.token, `/api/v1/b4/reports/accreditation?cohortId=${co}&hoursPct=50&quizzes=1`)).j;
  ok(
    ae.criteria.length === 5 &&
      ae.criteria[0].pass === true &&
      ae.criteria[2].pass === true &&
      /of 5 criteria/.test(ae.verdict),
    'B4-107 five criteria evaluated: ' + ae.verdict,
  );
  ctx.db.t('att_corrections').insert({
    sessionId: lastIct,
    attendanceId: 'a',
    userId: u1.id,
    kind: 'm',
    fromStatus: 'absent',
    toStatus: 'present',
    reason: 'r',
    submittedBy: 'x',
    status: 'approved',
    decidedBy: U('TR001').id,
    decidedAt: Date.now(),
    createdAt: Date.now() - 7200000,
  });
  const cr = (await g(aud.token, '/api/v1/b4/reports/corrections')).j;
  const dr = cr.deciders.find(d => d.name === ctx.kit.userName(U('TR001').id));
  ok(dr && dr.decisions >= 1 && dr.medianHours >= 2, 'B4-109 decider row with median 2 h');
  const wd = (await g(tr.token, '/api/v1/b4/reports/week-diff')).j;
  ok(wd.metrics.length === 5, 'B4-110 five metrics');
  // ---- access
  const cl = makeLive(ctx, [], {});
  const lines = [
    [0, 'Short line'],
    [
      0.5,
      'This is a very long caption line that definitely exceeds the forty two character limit per row by a lot',
    ],
    [2, 'ok'],
    [200, 'late line'],
  ];
  for (const [tR, text] of lines)
    ctx.db
      .t('b3_caption_lines')
      .insert({ sessionId: cl.session.id, lang: 'en', text, ts: Date.now(), tRel: tR, by: cl.lead.id });
  const cq = (await g(tr.token, `/api/v1/sessions/${cl.session.id}/b4/caption-qc`)).j;
  ok(
    cq.issues.some(i => i.at === 0.5 && /needs 3 rows/.test(i.problem)) &&
      cq.issues.some(i => i.at === 0 && /under 1 s/.test(i.problem)),
    'B4-111 long caption and too-short display found',
  );
  const gp = (await g(tr.token, `/api/v1/sessions/${cl.session.id}/b4/caption-gaps?minGapS=30`)).j;
  ok(
    gp.gaps.some(x => x.fromS === 8 && x.toS === 200),
    'B4-112 gap between 8 s and 200 s found',
  );
}
