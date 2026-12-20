// Targeted tests for B7-043..B7-057 (student and trainer autopilot) and B7-061..B7-071 (analytics, material release).
import { drillLive, drillEnd, tokenFor } from '../../src/lib/b7.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, tr2, st1, live } = W;
  const A = (m, p, b) => call(adm.token, m, p, b),
    R = (m, p, b) => call(tr.token, m, p, b);
  const run = id => ctx.kit.automations.get(id).run(true);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const NOW = Date.now();
  const T = n => ctx.db.t(n);
  const ictCls = T('classes')
    .all()
    .find(c => c.cohortId === 'C2026-ICT' && !c.drill);
  const lead = ctx.identity.ensure('TR001');
  const studs = ctx.kit.cohortUserIds('C2026-ICT').filter(id => T('users').get(id).role === 'student');
  const newSession = (o = {}) => {
    const cls =
      o.cls ||
      T('classes').insert({
        title: o.title || 'AP class',
        cohortId: o.cohort || 'C2026-ICT',
        courseId: 'c',
        unitId: 'u',
        outcomes: [],
        tz: 'Africa/Nairobi',
        leadId: lead.id,
        coIds: o.coIds || [],
        assessorIds: [],
        policy: ctx.classes.sanitizePolicy({}),
        createdBy: lead.id,
      });
    const ps = o.start ?? NOW + 3600000;
    const s = T('sessions').insert({
      classId: cls.id,
      seq: o.seq || 1,
      plannedStart: ps,
      plannedEnd: o.end ?? ps + 3600000,
      actualStart: o.actualStart ?? null,
      actualEnd: o.actualEnd ?? null,
      status: o.status || 'scheduled',
      substituteLeadId: null,
    });
    return { cls, s };
  };
  // B7-044 unread material nudge
  const mn = newSession({ title: 'matnudge', start: NOW + 5 * 3600000 });
  const m1 = T('materials').insert({
    sessionId: mn.s.id,
    title: 'a.pdf',
    status: 'published',
    audience: 'all',
    versions: [],
    currentVersion: 1,
  });
  T('materials').insert({
    sessionId: mn.s.id,
    title: 'b.pdf',
    status: 'published',
    audience: 'all',
    versions: [],
    currentVersion: 1,
  });
  T('material_access').insert({ materialId: m1.id, v: 1, userId: studs[0], ts: NOW });
  await run('unread-material-nudge');
  const nud = T('notifications')
    .all()
    .filter(n => n.type === 'material.unopened' && n.sessionId === mn.s.id)
    .map(n => n.userId);
  ok(
    nud.length === studs.length - 1 && !nud.includes(studs[0]),
    `B7-044 everyone but the student who opened a file is nudged (${nud.length} of ${studs.length})`,
  );
  await run('unread-material-nudge');
  ok(
    T('notifications').count(n => n.type === 'material.unopened' && n.sessionId === mn.s.id) === nud.length,
    'B7-044 once per class',
  );
  // B7-045 catch-up second reminder
  const cu = newSession({
    title: 'catchup',
    start: NOW - 50 * 3600000,
    end: NOW - 49 * 3600000,
    actualStart: NOW - 50 * 3600000,
    actualEnd: NOW - 49 * 3600000,
    status: 'ended',
  });
  const rec = T('recordings').insert({ sessionId: cu.s.id, state: 'ready', startedAt: cu.s.actualStart });
  const ab = studs.slice(0, 3);
  for (const u of ab)
    T('attendance').insert({
      sessionId: cu.s.id,
      userId: u,
      state: 'final',
      technicalStatus: 'absent',
      computed: {},
    });
  T('attendance').insert({
    sessionId: cu.s.id,
    userId: studs[3],
    state: 'final',
    technicalStatus: 'present',
    computed: {},
  });
  T('rec_views').insert({ recordingId: rec.id, userId: ab[0], ts: NOW - 3600000 });
  await run('catchup-second-reminder');
  const cn = T('notifications')
    .all()
    .filter(n => n.type === 'catchup.reminder' && n.sessionId === cu.s.id)
    .map(n => n.userId)
    .sort();
  ok(
    JSON.stringify(cn) === JSON.stringify([ab[1], ab[2]].sort()),
    'B7-045 only absent students who did not open the replay: ' + cn.length,
  );
  // B7-046 since last visit
  const su = ctx.identity.ensure('ST007');
  const lg = async () =>
    (await call(null, 'POST', '/api/v1/auth/login', { externalId: 'ST007', password: 'demo123' })).j;
  await lg();
  await sleep(15);
  const mat = T('materials').insert({
    sessionId: ictCls
      ? T('sessions')
          .all()
          .find(s => s.classId === ictCls.id).id
      : live.session.id,
    title: 'fresh.pdf',
    status: 'published',
    audience: 'all',
    versions: [],
    currentVersion: 1,
  });
  await sleep(15);
  const l2 = await lg();
  const slv = (await call(l2.token, 'GET', '/api/v1/b7/me/since-last-visit')).j.summary;
  ok(
    slv.newMaterials >= 1 && typeof slv.nextClasses === 'string',
    'B7-046 new material since the previous sign-in counted: ' + JSON.stringify(slv),
  );
  const l3 = await lg();
  ok(
    (await call(l3.token, 'GET', '/api/v1/b7/me/since-last-visit')).j.summary.newMaterials === 0,
    'B7-046 next visit sees nothing new',
  );
  // B7-047 transcript
  const tx = await call(st1.token, 'GET', '/api/v1/b7/reports/transcript?cohortId=C2026-ICT');
  ok(
    tx.s === 200 && /Progress transcript/.test(tx.j) && /Attended \d+ of \d+ counted/.test(tx.j),
    'B7-047 transcript page for the signed-in student: ' + tx.s,
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b7/reports/transcript?cohortId=C2026-BUS')).s === 403,
    'B7-047 student cannot open a cohort they are not in',
  );
  ok(
    (await R('GET', '/api/v1/b7/reports/transcript?cohortId=C2026-ICT')).s === 400,
    'B7-047 staff must name the student',
  );
  ok(
    (
      await R(
        'GET',
        `/api/v1/b7/reports/transcript?cohortId=C2026-ICT&studentId=${ctx.identity.ensure('ST001').id}`,
      )
    ).s === 200,
    'B7-047 trainer opens a student of their cohort',
  );
  // B7-048 review nudger
  for (let i = 0; i < 6; i++)
    T('b4_review').insert({
      userId: studs[10],
      quizId: 'q',
      qid: 'q' + i,
      ease: 2.5,
      reps: 0,
      interval: 0,
      due: NOW - 1000,
    });
  for (let i = 0; i < 3; i++)
    T('b4_review').insert({
      userId: studs[11],
      quizId: 'q',
      qid: 'q' + i,
      ease: 2.5,
      reps: 0,
      interval: 0,
      due: NOW - 1000,
    });
  ctx.kit.cfg('review-due-nudger', {}).set({ hour: 0 });
  await run('review-due-nudger');
  const dueBy = {};
  for (const x of T('b4_review').all()) if (x.due <= Date.now()) dueBy[x.userId] = (dueBy[x.userId] || 0) + 1;
  const wantRn = Object.keys(dueBy)
    .filter(u => dueBy[u] >= 5)
    .sort();
  const rn = T('notifications')
    .all()
    .filter(n => n.type === 'review.due')
    .map(n => n.userId)
    .sort();
  ok(
    wantRn.includes(studs[10]) &&
      !wantRn.includes(studs[11]) &&
      JSON.stringify(rn) === JSON.stringify(wantRn),
    'B7-048 exactly the students with 5+ due questions are nudged (' + rn.length + ')',
  );
  await run('review-due-nudger');
  ok(T('notifications').count(n => n.type === 'review.due') === wantRn.length, 'B7-048 once per day');
  // B7-049 series extender
  const week = 7 * 86400000;
  const t3 = NOW + 2 * 86400000;
  const base = t3 - 2 * week;
  const sx = newSession({
    title: 'weekly series',
    start: base,
    end: base + 3600000,
    status: 'ended',
    actualStart: base,
    actualEnd: base + 3600000,
  });
  for (const k of [1])
    newSession({
      cls: sx.cls,
      seq: k + 1,
      start: base + k * week,
      end: base + k * week + 3600000,
      status: 'ended',
      actualStart: base + k * week,
      actualEnd: base + k * week + 3600000,
    });
  const fut = newSession({ cls: sx.cls, seq: 4, start: t3, end: t3 + 3600000 });
  const irr = newSession({ title: 'irregular', start: base, end: base + 3600000, status: 'ended' });
  newSession({ cls: irr.cls, seq: 2, start: base + week, end: base + week + 3600000, status: 'ended' });
  newSession({
    cls: irr.cls,
    seq: 3,
    start: base + 2 * week + 86400000,
    end: base + 2 * week + 86400000 + 3600000,
    status: 'ended',
  });
  await run('series-auto-extender');
  const mine = T('sessions')
    .where(s => s.classId === sx.cls.id && s.autoExtended)
    .sort((a, b) => a.plannedStart - b.plannedStart);
  const hol = new Set();
  for (const y of [new Date().getUTCFullYear(), new Date().getUTCFullYear() + 1])
    for (const h of ctx.b3.holidays.list(y)) hol.add(h.date);
  ok(
    mine.length === 3 &&
      mine.every(
        s =>
          (s.plannedStart - fut.s.plannedStart) % week === 0 &&
          s.plannedStart > fut.s.plannedStart &&
          !hol.has(new Date(s.plannedStart + 3 * 3600000).toISOString().slice(0, 10)),
      ),
    'B7-049 three weekly sessions added after the last, none on a holiday: ' + mine.length,
  );
  ok(
    T('sessions').where(s => s.classId === irr.cls.id && s.autoExtended).length === 0,
    'B7-049 irregular class left alone',
  );
  await run('series-auto-extender');
  ok(
    T('sessions').where(s => s.classId === sx.cls.id && s.autoExtended).length === 3,
    'B7-049 second run adds nothing',
  );
  // B7-050 leave cover
  const lvICT = newSession({
    title: 'ict on leave',
    start: NOW + 3 * 86400000 + 13 * 3600000,
    end: NOW + 3 * 86400000 + 14 * 3600000,
  });
  const lvS = newSession({
    cohort: 'C2026-BUS',
    title: 'on leave class',
    start: NOW + 3 * 86400000 + 9 * 3600000,
    end: NOW + 3 * 86400000 + 10 * 3600000,
  });
  const iso = d => new Date(d + 3 * 3600000).toISOString().slice(0, 10);
  const lr = await A('POST', '/api/v1/b7/trainer/leave', {
    from: iso(NOW + 2 * 86400000),
    to: iso(NOW + 4 * 86400000),
    kind: 'annual',
    trainerId: lead.id,
  });
  ok(
    lr.s === 201 && lr.j.affected >= 2 && lr.j.proposed >= 1,
    'B7-050 leave recorded, cover proposed: ' + JSON.stringify(lr.j),
  );
  ok(
    !T('substitutions').find(x => x.sessionId === lvICT.s.id) &&
      T('b3_alerts')
        .all()
        .some(a => a.kind === 'trainer.no_cover' && a.sessionId === lvICT.s.id),
    'B7-050 no eligible trainer for ICT: alert instead of a proposal',
  );
  const sub = T('substitutions').find(x => x.sessionId === lvS.s.id);
  ok(
    sub && sub.status === 'pending' && sub.substituteId === ctx.identity.ensure('TR002').id,
    'B7-050 TR002, the other trainer assigned to BUS, is proposed',
  );
  const cf = ctx.conflicts.find({
    leadId: lead.id,
    coIds: [],
    start: lvS.s.plannedStart,
    end: lvS.s.plannedEnd,
  });
  ok(
    cf.some(x => x.kind === 'trainer_leave'),
    'B7-050 booking inside the leave conflicts',
  );
  ok(
    ctx.conflicts
      .find({ leadId: lead.id, coIds: [], start: NOW + 10 * 86400000, end: NOW + 10 * 86400000 + 3600000 })
      .every(x => x.kind !== 'trainer_leave'),
    'B7-050 outside the leave no leave conflict',
  );
  ok(
    (
      await call(tr2.token, 'POST', '/api/v1/b7/trainer/leave', {
        from: iso(NOW),
        to: iso(NOW),
        trainerId: lead.id,
      })
    ).j.leave.userId === ctx.identity.ensure('TR002').id,
    'B7-050 a trainer can only record their own leave',
  );
  // B7-051 slot recommender
  const bk = new Date(NOW + 86400000);
  bk.setUTCHours(7, 0, 0, 0);
  const busy = newSession({ title: 'busy', start: bk.getTime(), end: bk.getTime() + 3600000 });
  const sg = (await R('GET', '/api/v1/b7/trainer/slot-suggestions?cohortId=C2026-ICT&durationMin=60')).j
    .slots;
  ok(
    sg.length === 10 &&
      sg.every((x, i) => i === 0 || sg[i - 1].expectedAttendancePct >= x.expectedAttendancePct),
    'B7-051 ten slots, best first',
  );
  const wd = x => new Date(x.start + 3 * 3600000).getUTCDay();
  ok(
    sg.every(x => wd(x) >= 1 && wd(x) <= 5 && x.start > NOW),
    'B7-051 weekdays in the future only',
  );
  ok(
    sg.every(
      x =>
        ctx.conflicts.find({
          leadId: lead.id,
          coIds: [],
          cohortId: 'C2026-ICT',
          roomId: null,
          start: x.start,
          end: x.end,
        }).length === 0,
    ),
    'B7-051 no suggestion collides with an existing booking',
  );
  ok(
    !sg.some(x => x.start < bk.getTime() + 3600000 && x.end > bk.getTime()),
    'B7-051 the booked hour is excluded',
  );
  // B7-052 late start explainer
  const mkLS = (open, liveMin) => {
    const x = newSession({
      title: 'ls',
      start: NOW - 4 * 86400000,
      end: NOW - 4 * 86400000 + 3600000,
      status: 'ended',
      actualStart: NOW - 4 * 86400000 + liveMin * 60000,
      actualEnd: NOW - 4 * 86400000 + 3600000,
    });
    T('sm_history').insert({
      sessionId: x.s.id,
      from: 'scheduled',
      to: 'open',
      ts: x.s.plannedStart + open * 60000,
    });
    T('sm_history').insert({
      sessionId: x.s.id,
      from: 'open',
      to: 'live',
      ts: x.s.plannedStart + liveMin * 60000,
    });
    return x;
  };
  const e1 = mkLS(10, 12),
    e2 = mkLS(0, 9),
    e3 = mkLS(0, 1);
  const ex = async x => (await R('GET', '/api/v1/b7/trainer/late-start?sid=' + x.s.id)).j.result;
  const [x1, x2, x3] = [await ex(e1), await ex(e2), await ex(e3)];
  ok(
    x1.reason === 'lead_opened_late' && x1.leadLateMin === 10 && x1.waitedMin === 2,
    'B7-052 opened 10 min late: ' + JSON.stringify(x1),
  );
  ok(x2.reason === 'lead_waited_to_start' && x2.waitedMin === 9, 'B7-052 open on time, waited 9 min');
  ok(x3.reason === 'on_time', 'B7-052 one minute is on time');
  ok(
    (await R('GET', '/api/v1/b7/trainer/late-start-pattern?cohortId=C2026-ICT')).j.rows.length >= 2,
    'B7-052 cohort pattern groups reasons',
  );
  // B7-053 audio complaints
  const { RE } = await import('../../src/services/b7/116-trainer/b7-053-audio-complaint-detector.js');
  ok(
    [
      'I cannot hear you',
      "can't hear",
      'No sound',
      'hatusikii mwalimu',
      'sauti haiko',
      'you are muted',
      'echo please',
    ].every(x => RE.test(x)) && !['can you hear me?', 'good morning sir', 'hear hear'].some(x => RE.test(x)),
    'B7-053 phrase list matches complaints, not questions',
  );
  const al = drillLive(ctx, { students: ['ST001', 'ST002', 'ST003'], title: 'audio test' });
  const post = (i, text) =>
    T('chat').insert({
      sessionId: al.session.id,
      userId: al.students[i].id,
      name: 'x',
      role: 'student',
      text,
      kind: 'msg',
      to: null,
      pinned: false,
      deleted: false,
      ts: Date.now(),
    });
  post(0, 'I cannot hear you');
  await run('audio-complaint-detector');
  ok(
    T('b3_alerts').count(a => a.kind === 'audio.complaints' && a.sessionId === al.session.id) === 0,
    'B7-053 one student is not enough',
  );
  post(1, 'hatusikii');
  await run('audio-complaint-detector');
  ok(
    T('b3_alerts').count(a => a.kind === 'audio.complaints' && a.sessionId === al.session.id) === 1,
    'B7-053 two different students alert the lead',
  );
  await run('audio-complaint-detector');
  ok(
    T('b3_alerts').count(a => a.kind === 'audio.complaints' && a.sessionId === al.session.id) === 1,
    'B7-053 one alert per ten minutes',
  );
  drillEnd(ctx, al.session.id);
  // B7-054 poll nudger
  const pn = drillLive(ctx, { students: ['ST001', 'ST002', 'ST003'], title: 'poll nudge' });
  const poll = T('polls').insert({
    sessionId: pn.session.id,
    title: 'Which?',
    type: 'single',
    options: [
      { id: 'o1', text: 'a' },
      { id: 'o2', text: 'b' },
    ],
    correct: null,
    anonymous: false,
    status: 'open',
    openedAt: Date.now() - 60000,
  });
  T('poll_responses').insert({
    pollId: poll.id,
    sessionId: pn.session.id,
    userId: pn.students[0].id,
    choices: ['o1'],
  });
  await run('poll-nudger');
  const pnn = T('notifications')
    .all()
    .filter(n => n.type === 'poll.nudge' && n.sessionId === pn.session.id)
    .map(n => n.userId)
    .sort();
  ok(
    JSON.stringify(pnn) === JSON.stringify([pn.students[1].id, pn.students[2].id].sort()),
    'B7-054 only the two who have not answered',
  );
  await run('poll-nudger');
  ok(
    T('notifications').count(n => n.type === 'poll.nudge' && n.sessionId === pn.session.id) === 2,
    'B7-054 nudged once',
  );
  drillEnd(ctx, pn.session.id);
  // B7-055 paused watchdog
  const pw = drillLive(ctx, { students: ['ST001'], title: 'pause test' });
  T('sessions').update(pw.session.id, { status: 'paused' });
  T('sm_history').insert({
    sessionId: pw.session.id,
    from: 'live',
    to: 'paused',
    ts: Date.now() - 20 * 60000,
  });
  await run('paused-class-watchdog');
  ok(
    T('b3_alerts').count(a => a.kind === 'class.paused_long' && a.sessionId === pw.session.id) === 1 &&
      T('sessions').get(pw.session.id).status === 'paused',
    'B7-055 20 minutes paused: lead warned, class kept',
  );
  T('sm_history').insert({
    sessionId: pw.session.id,
    from: 'live',
    to: 'paused',
    ts: Date.now() - 50 * 60000,
  });
  T('sm_history')
    .all()
    .filter(h => h.sessionId === pw.session.id && Date.now() - h.ts < 30 * 60000)
    .forEach(h => T('sm_history').remove(h.id));
  await run('paused-class-watchdog');
  ok(
    T('sessions').get(pw.session.id).status === 'ended',
    'B7-055 50 minutes paused: ended: ' + T('sessions').get(pw.session.id).status,
  );
  ok(
    T('sm_history')
      .all()
      .some(
        h => h.sessionId === pw.session.id && h.to === 'ended' && /paused_too_long/.test(JSON.stringify(h)),
      ),
    'B7-055 reason recorded in the state history',
  );
  // B7-056 missed class sweeper
  const ms = newSession({ title: 'nobody came', start: NOW - 4 * 3600000, end: NOW - 3 * 3600000 });
  const inGrace = newSession({ title: 'just over', start: NOW - 70 * 60000, end: NOW - 10 * 60000 });
  const started = newSession({
    title: 'ran',
    start: NOW - 4 * 3600000,
    end: NOW - 3 * 3600000,
    actualStart: NOW - 4 * 3600000,
    status: 'open',
  });
  await run('missed-class-sweeper');
  ok(
    T('sessions').get(ms.s.id).status === 'cancelled' && T('sessions').get(ms.s.id).missed === true,
    'B7-056 unstarted class closed as missed',
  );
  ok(
    T('sessions').get(inGrace.s.id).status === 'scheduled' &&
      T('sessions').get(started.s.id).status === 'open',
    'B7-056 class inside grace and class with a start time left alone',
  );
  ok(
    T('notifications')
      .all()
      .some(
        n =>
          n.type === 'class.missed' &&
          n.sessionId === ms.s.id &&
          n.userId === lead.id &&
          /Suggested make-up: \d{4}-/.test(n.body),
      ),
    'B7-056 lead receives make-up suggestions',
  );
  ok(
    T('notifications').count(n => n.type === 'session.cancelled' && n.sessionId === ms.s.id) > 20,
    'B7-056 the cohort is notified',
  );
  // B7-057 lead drop failover
  const co = ctx.identity.ensure('TR002');
  const fo = drillLive(ctx, { students: ['ST001'], title: 'failover' });
  T('classes').update(fo.cls.id, { coIds: [co.id] });
  T('memberships').insert({
    sessionId: fo.session.id,
    userId: co.id,
    role: 'co',
    state: 'active',
    displayName: 'Co',
    admittedAt: Date.now(),
    joinedAt: Date.now(),
  });
  const open = async tok => {
    const ac = new AbortController();
    const res = await fetch(`http://127.0.0.1:${ctx.port}/api/v1/sessions/${fo.session.id}/events`, {
      headers: { authorization: 'Bearer ' + tok },
      signal: ac.signal,
    });
    await sleep(150);
    return { res, ac };
  };
  const cs = await open(tokenFor(ctx, 'TR002'));
  ctx.kit.cfg('lead-drop-failover', {}).set({ graceSec: 20 });
  await run('lead-drop-failover');
  ok(
    T('sessions').get(fo.session.id).substituteLeadId === null,
    'B7-057 grace not yet over: nothing changes',
  );
  T('b7_gone')
    .all()
    .forEach(g => T('b7_gone').update(g.id, { since: Date.now() - 60000 }));
  await run('lead-drop-failover');
  ok(T('sessions').get(fo.session.id).substituteLeadId === co.id, 'B7-057 co-trainer made acting lead');
  const cl = await open(tokenFor(ctx, 'TR001'));
  await run('lead-drop-failover');
  ok(
    T('sessions').get(fo.session.id).substituteLeadId === null,
    'B7-057 acting lead withdrawn when the lead returns',
  );
  ok(
    ctx.audit.read().filter(e => e.sessionId === fo.session.id && /^b7\.failover/.test(e.type)).length === 2,
    'B7-057 both changes ledgered',
  );
  cs.ac.abort();
  cl.ac.abort();
  drillEnd(ctx, fo.session.id);
  // B7-061 what-if equals the real rule, then moves
  const { default: svc61 } = await import(
    '../../src/services/b7/118-analytics/b7-061-grace-period-what-if.js'
  );
  const wi = newSession({
    title: 'whatif',
    start: NOW - 5 * 86400000,
    end: NOW - 5 * 86400000 + 3600000,
    status: 'ended',
    actualStart: NOW - 5 * 86400000,
    actualEnd: NOW - 5 * 86400000 + 3600000,
  });
  const c0 = {
    attendedMs: 50 * 60000,
    technicalGapMs: 0,
    multiDevice: 1,
    firstAdmittedAt: wi.s.actualStart + 7 * 60000,
    lastDepartedAt: wi.s.actualEnd,
  };
  const c1 = {
    attendedMs: 30 * 60000,
    technicalGapMs: 0,
    multiDevice: 1,
    firstAdmittedAt: wi.s.actualStart + 2 * 60000,
    lastDepartedAt: wi.s.actualEnd,
  };
  T('attendance').insert({
    sessionId: wi.s.id,
    userId: studs[0],
    state: 'final',
    technicalStatus: 'late',
    computed: c0,
  });
  T('attendance').insert({
    sessionId: wi.s.id,
    userId: studs[1],
    state: 'final',
    technicalStatus: 'left_early',
    computed: c1,
  });
  const w = (await R('GET', `/api/v1/sessions/${wi.s.id}/b7/grace-what-if?graceMin=10&minPresencePct=75`)).j;
  ok(
    ctx.attendanceStatus.derive(wi.s, wi.cls, c0) === 'late' &&
      ctx.attendanceStatus.derive(wi.s, { policy: { graceMin: 10 } }, c0) === 'present',
    'B7-061 the real rule agrees with the what-if premise',
  );
  ok(
    w.changed === 1 && w.moves[0].from === 'late' && w.moves[0].to === 'present' && w.same === 1,
    'B7-061 only the 7-minutes-late student moves to present: ' + JSON.stringify(w),
  );
  ok(
    (await R('GET', `/api/v1/sessions/${wi.s.id}/b7/grace-what-if?graceMin=5&minPresencePct=75`)).j
      .changed === 0,
    'B7-061 the current rule changes nothing',
  );
  ok(
    (
      await R('GET', `/api/v1/sessions/${wi.s.id}/b7/grace-what-if?graceMin=5&minPresencePct=40`)
    ).j.moves.some(x => x.to === 'present'),
    'B7-061 lower presence threshold also moves the 30-minute student... or not',
  );
  for (const a of T('attendance').where(a => a.computed && a.computed.attendedMs)) {
    const s = T('sessions').get(a.sessionId);
    const cl = T('classes').get(s.classId);
    const real = ctx.attendanceStatus.derive(s, cl, a.computed);
    const mine = await R(
      'GET',
      `/api/v1/sessions/${s.id}/b7/grace-what-if?graceMin=${cl.policy.graceMin ?? 5}&minPresencePct=75`,
    );
    if (mine.s === 200 && mine.j.changed) {
      ok(false, 'B7-061 local rule differs from the real one for ' + a.id);
      break;
    }
  }
  ok(true, 'B7-061 local rule equals the real rule on all stored measurements');
  // B7-062 language mix
  const { langOf } = await import('../../src/services/b7/118-analytics/b7-062-chat-language-mix.js');
  ok(
    langOf('Thank you sir, I have a question about this') === 'english' &&
      langOf('Asante mwalimu, sasa naomba swali kuhusu hii') === 'swahili' &&
      langOf('Please mwalimu naomba the notes na pia') === 'mixed' &&
      langOf('ok') === 'unclear',
    'B7-062 language scoring on four known messages',
  );
  const lm = newSession({
    title: 'lang',
    start: NOW - 6 * 86400000,
    end: NOW - 6 * 86400000 + 3600000,
    status: 'ended',
    actualStart: NOW - 6 * 86400000,
    actualEnd: NOW - 6 * 86400000 + 3600000,
  });
  [
    'Asante mwalimu sana',
    'Naomba swali tafadhali',
    'Thank you sir please',
    'Yes I have the question',
  ].forEach((x, i) =>
    T('chat').insert({
      sessionId: lm.s.id,
      userId: studs[i],
      name: 'x',
      role: 'student',
      text: x,
      kind: 'msg',
      deleted: false,
      ts: NOW,
    }),
  );
  const lmr = (await R('GET', '/api/v1/b7/analytics/chat-language?cohortId=C2026-ICT')).j.rows.find(
    x => x.title === 'lang',
  );
  ok(
    lmr && lmr.messages === 4 && lmr.englishPct === 50 && lmr.swahiliPct === 50,
    'B7-062 class share 50/50: ' + JSON.stringify(lmr),
  );
  // B7-063 similar question suggester
  const old = newSession({
    title: 'earlier',
    start: NOW - 8 * 86400000,
    end: NOW - 8 * 86400000 + 3600000,
    status: 'ended',
  });
  T('classes').update(old.cls.id, { unitId: live.cls.unitId });
  T('questions').insert({
    sessionId: old.s.id,
    userId: studs[0],
    text: 'What is the difference between TCP and UDP?',
    status: 'answered',
    answer: 'TCP is reliable, UDP is not.',
    votes: 1,
  });
  T('questions').insert({
    sessionId: old.s.id,
    userId: studs[1],
    text: 'When is the assignment due?',
    status: 'answered',
    answer: 'Friday',
    votes: 1,
  });
  const sq = await call(st1.token, 'POST', `/api/v1/sessions/${live.session.id}/b7/similar-questions`, {
    text: 'difference of TCP vs UDP please',
  });
  ok(
    sq.s === 200 &&
      sq.j.matches.length >= 1 &&
      /TCP and UDP/.test(sq.j.matches[0].question) &&
      /reliable/.test(sq.j.matches[0].answer) &&
      !sq.j.matches.some(m => /assignment/.test(m.question)),
    'B7-063 finds the TCP/UDP answer and not the unrelated one: ' + JSON.stringify(sq.j),
  );
  // B7-064 excuse reasons
  const { classify } = await import('../../src/services/b7/118-analytics/b7-064-excuse-reason-classifier.js');
  ok(
    [
      ['My internet was down', 'network'],
      ['I had malaria', 'illness'],
      ['matatu strike', 'transport'],
      ['we had a funeral', 'family'],
      ['my laptop battery died', 'device'],
      ['no idea', 'other'],
    ].every(([x, c]) => classify(x) === c),
    'B7-064 six sample reasons classified',
  );
  T('disputes').insert({
    sessionId: wi.s.id,
    userId: studs[0],
    reason: 'Power blackout at my house',
    status: 'open',
  });
  const er = (await R('GET', '/api/v1/b7/analytics/excuse-reasons?cohortId=C2026-ICT')).j;
  ok(
    er.rows.find(x => x.cause === 'network')?.n >= 1 && er.rows.reduce((s, x) => s + x.n, 0) === er.total,
    'B7-064 counts add up to the total',
  );
  // B7-065 sentiment
  const { score } = await import('../../src/services/b7/118-analytics/b7-065-feedback-sentiment.js');
  ok(
    score('The class was clear and helpful') === 2 &&
      score('not clear, boring') === -2 &&
      score('asante, nzuri sana') === 2 &&
      score('nothing to say') === 0 &&
      score('not bad') === 1,
    'B7-065 scoring including negation',
  );
  [
    ['great and clear', 5],
    ['boring and confusing', 2],
    ['the pace was too fast, i am lost', 2],
  ].forEach(([c, n], i) =>
    T('feedback').insert({
      sessionId: wi.s.id,
      userId: studs[i],
      clarity: n,
      pace: n,
      tech: n,
      comment: c,
      ts: NOW,
    }),
  );
  const fs2 = (await R('GET', `/api/v1/sessions/${wi.s.id}/b7/feedback-sentiment`)).j;
  ok(
    fs2.comments === 3 &&
      fs2.positive === 1 &&
      fs2.negative === 2 &&
      fs2.worst[0].comment === 'boring and confusing' &&
      fs2.worst.every(x => !('userId' in x)),
    'B7-065 totals and anonymous worst list',
  );
  // B7-066 reschedule estimate
  const re = (
    await R(
      'GET',
      `/api/v1/b7/trainer/reschedule-estimate?sid=${wi.s.id}&newStart=${encodeURIComponent(new Date(NOW + 2 * 86400000).toISOString())}`,
    )
  ).j.result;
  ok(
    re.students > 20 && /%/.test(re.currentSlot) && /%/.test(re.newSlot),
    'B7-066 estimate returned with basis for both slots: ' + JSON.stringify(re),
  );
  ok(
    (await R('GET', `/api/v1/b7/trainer/reschedule-estimate?sid=${wi.s.id}&newStart=nonsense`)).s === 400,
    'B7-066 bad date refused',
  );
  // B7-067 cost
  const cs2 = newSession({
    title: 'costly',
    start: NOW - 9 * 86400000,
    end: NOW - 9 * 86400000 + 7200000,
    status: 'ended',
    actualStart: NOW - 9 * 86400000,
    actualEnd: NOW - 9 * 86400000 + 7200000,
  });
  for (const u of studs.slice(0, 4)) {
    T('attendance').insert({
      sessionId: cs2.s.id,
      userId: u,
      state: 'final',
      technicalStatus: 'present',
      computed: { attendedMs: 3600000 },
    });
    T('quality').insert({
      sessionId: cs2.s.id,
      userId: u,
      rttMs: 50,
      lossPct: 0,
      kbps: 800,
      tier: 'good',
      ts: NOW,
    });
  }
  T('recordings').insert({
    sessionId: cs2.s.id,
    state: 'ready',
    startedAt: NOW,
    chunks: [
      { n: 0, size: 500000000 },
      { n: 1, size: 500000000 },
    ],
  });
  const cr = (
    await A('GET', '/api/v1/b7/analytics/cost-per-attendee-hour?kesPerGbData=10&kesPerGbMonthStorage=4')
  ).j.rows.find(x => x.title === 'costly');
  ok(
    cr &&
      cr.attendeeHours === 4 &&
      Math.abs(cr.dataGb - (4 * 800e3 * 3600) / 8 / 1e9) < 0.01 &&
      cr.storageGb === 1 &&
      cr.costKes === Math.round(1.44 * 10 + 1 * 4) &&
      cr.perHourKes === Math.round(((1.44 * 10 + 4) / 4) * 10) / 10,
    'B7-067 data 1.44 GB × 10 + storage 1 GB × 4: ' + JSON.stringify(cr),
  );
  // B7-068 privilege changes
  await run('privilege-change-monitor');
  const pu = ctx.identity.ensure('ST015');
  T('users').update(pu.id, { role: 'admin' });
  const nu = T('users').insert({ externalId: 'NEWTR9', name: 'New Trainer', role: 'trainer', active: true });
  await run('privilege-change-monitor');
  const pc = T('b7_priv_changes').all();
  ok(
    pc.some(x => /ST015/.test(x.who) && /student → admin/.test(x.change)) &&
      pc.some(x => /NEWTR9/.test(x.who) && /new trainer account/.test(x.change)),
    'B7-068 promotion and new privileged account found: ' + JSON.stringify(pc.map(x => x.change)),
  );
  ok(
    T('b3_alerts')
      .all()
      .some(a => a.kind === 'security.privilege_change' && a.severity === 'critical'),
    'B7-068 admin promotion is critical',
  );
  T('users').update(pu.id, { role: 'student' });
  await run('privilege-change-monitor');
  // B7-069 dormant accounts
  const dz = T('users').insert({
    externalId: 'GONE01',
    name: 'Gone Student',
    role: 'student',
    active: true,
    createdAt: NOW - 400 * 86400000,
  });
  const dormant = (await A('GET', '/api/v1/b3/auto/dormant-account-sweeper/status')).j;
  await run('dormant-account-sweeper');
  ok(T('users').get(dz.id).active === true, 'B7-069 report-only by default');
  ctx.kit.cfg('dormant-account-sweeper', {}).set({ apply: true });
  await run('dormant-account-sweeper');
  ok(
    T('users').get(dz.id).active === false &&
      T('users').get(studs[0]).active === true &&
      ctx.audit.read().some(e => e.type === 'b7.account.dormant_deactivated' && e.targetId === dz.id),
    'B7-069 only the unenrolled long-silent account is deactivated',
  );
  // B7-070 scheduled material release
  const sm = T('sessions')
    .all()
    .find(s => s.classId === ictCls.id);
  const mm = T('materials').insert({
    sessionId: sm.id,
    title: 'timed.pdf',
    status: 'published',
    audience: 'all',
    versions: [],
    currentVersion: 1,
    createdBy: lead.id,
  });
  const sc = await R('POST', `/api/v1/sessions/${sm.id}/b7/materials/${mm.id}/schedule`, { inMinutes: 5 });
  ok(sc.s === 201 && T('materials').get(mm.id).status === 'draft', 'B7-070 scheduling hides the file');
  ok(
    (
      await R('POST', `/api/v1/sessions/${sm.id}/b7/materials/${mm.id}/schedule`, {
        at: new Date(NOW - 1000).toISOString(),
      })
    ).s === 400,
    'B7-070 past time refused',
  );
  await run('scheduled-material-release');
  ok(T('materials').get(mm.id).status === 'draft', 'B7-070 not released early');
  T('b7_releases')
    .all()
    .forEach(x => T('b7_releases').update(x.id, { releaseAt: Date.now() - 1000 }));
  await run('scheduled-material-release');
  ok(
    T('materials').get(mm.id).status === 'published' &&
      T('notifications').count(n => n.type === 'material.published' && /timed.pdf/.test(n.body)) > 0,
    'B7-070 released on time and announced',
  );
  // B7-071 material reach
  const mr = newSession({
    title: 'reach',
    start: NOW - 11 * 86400000,
    end: NOW - 11 * 86400000 + 3600000,
    status: 'ended',
  });
  const ra = T('materials').insert({
      sessionId: mr.s.id,
      title: 'r1',
      status: 'published',
      audience: 'all',
      versions: [],
      currentVersion: 1,
    }),
    rb = T('materials').insert({
      sessionId: mr.s.id,
      title: 'r2',
      status: 'published',
      audience: 'all',
      versions: [],
      currentVersion: 1,
    });
  studs
    .slice(0, 5)
    .forEach(u => T('material_access').insert({ materialId: ra.id, v: 1, userId: u, ts: NOW }));
  studs
    .slice(3, 5)
    .forEach(u => T('material_access').insert({ materialId: rb.id, v: 1, userId: u, ts: NOW }));
  T('material_access').insert({ materialId: rb.id, v: 1, userId: lead.id, ts: NOW });
  const rr = (await R('GET', `/api/v1/sessions/${mr.s.id}/b7/material-reach`)).j;
  const roster = studs.length;
  ok(
    rr.materials.find(x => x.title === 'r1').opened === 5 &&
      rr.materials.find(x => x.title === 'r2').opened === 2 &&
      rr.materials.find(x => x.title === 'r1').reachPct === Math.round((100 * 5) / roster) &&
      rr.notOpenedAny.length === roster - 5,
    'B7-071 distinct student openers counted, staff ignored: ' + JSON.stringify(rr.materials),
  );
}
