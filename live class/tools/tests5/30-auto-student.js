// Targeted tests for the autonomous services on ended classes (B5-032..041, 046, 047, 105) and the student assistant (B5-059..068).
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { tr, adm, st1, st2, U, lastIct } = W;
  const CO = 'C2026-ICT';
  const auto = id => ctx.kit.automations.get(id);
  const cfg = (id, v) => ctx.kit.cfg(id, {}).set(v);
  const alerts = k =>
    ctx.db
      .t('b3_alerts')
      .all()
      .filter(a => a.kind === k);
  const notes = (type, uid) =>
    ctx.db
      .t('notifications')
      .all()
      .filter(n => n.type === type && (!uid || n.userId === uid));
  const DAY = 86400000,
    now = Date.now();
  const A = ['present', 'late', 'left_early'];
  const sess = ctx.kit.endedSessions({ cohortId: CO });
  const st = (s, u) => {
    const a = ctx.db.t('attendance').find(x => x.sessionId === s.id && x.userId === u);
    return a ? ctx.kit.statusOf(a) : null;
  };
  const studs = ctx.kit.cohortUserIds(CO).filter(u => ctx.db.t('users').get(u).role === 'student');
  const me = U('ST001').id;
  // B5-040 recap publisher
  cfg('class-recap-publisher', { withinHours: 200, afterMin: 0 });
  await auto('class-recap-publisher').run(true);
  const expectRecaps = ctx.kit.sessionsWhere(
    s => s.status === 'ended' && s.actualEnd && now - s.actualEnd <= 200 * 3600000,
  ).length;
  ok(
    ctx.db.t('b5_recaps').count() === expectRecaps && expectRecaps > 0,
    `B5-040 recaps ${ctx.db.t('b5_recaps').count()} = ended classes in window ${expectRecaps}`,
  );
  const n1 = notes('b5.recap').length;
  await auto('class-recap-publisher').run(true);
  ok(
    notes('b5.recap').length === n1 && ctx.db.t('b5_recaps').count() === expectRecaps,
    'B5-040 rerun builds and sends nothing new',
  );
  const rc = await call(st1.token, 'GET', `/api/v1/sessions/${lastIct}/b5/recap`);
  ok(rc.s === 200 && rc.j.recap.sessionId === lastIct, 'B5-040 student reads the recap');
  ok(
    (await call(st1.token, 'GET', `/api/v1/sessions/${W.live.session.id}/b5/recap`)).s === 404,
    'B5-040 missing recap is 404',
  );
  // B5-041 cohort snapshot
  cfg('cohort-health-snapshot', { hourFrom: 0 });
  await auto('cohort-health-snapshot').run(true);
  const cohorts = new Set(
    ctx.db
      .t('classes')
      .all()
      .map(k => k.cohortId),
  ).size;
  ok(ctx.db.t('b5_cohort_snap').count() === cohorts, 'B5-041 one snapshot per cohort');
  await auto('cohort-health-snapshot').run(true);
  ok(ctx.db.t('b5_cohort_snap').count() === cohorts, 'B5-041 second run adds none');
  const snap = ctx.db.t('b5_cohort_snap').find(x => x.cohortId === CO);
  let a8 = 0,
    n8 = 0;
  for (const s of sess.filter(s => (s.actualStart || s.plannedStart) >= now - 7 * DAY))
    for (const a of ctx.db.t('attendance').where(a => a.sessionId === s.id)) {
      const x = ctx.kit.statusOf(a);
      if (A.includes(x)) {
        a8++;
        n8++;
      } else if (x === 'absent') n8++;
    }
  ok(
    snap.attendancePct === (n8 ? Math.round((1000 * a8) / n8) / 10 : null),
    `B5-041 7-day attendance ${snap.attendancePct} matches raw`,
  );
  // B5-035 retention expiry warner
  const sLast = ctx.db.t('sessions').get(lastIct),
    kLast = ctx.kit.cls(sLast);
  const ageDays = (now - sLast.actualEnd) / DAY;
  ctx.db
    .t('classes')
    .update(kLast.id, { policy: { ...kLast.policy, retentionDays: Math.ceil(ageDays) + 5 } });
  const rec = ctx.db
    .t('recordings')
    .insert({ sessionId: lastIct, state: 'complete', startedAt: sLast.actualStart, durationMs: 300000 });
  await auto('retention-expiry-warner').run(true);
  const rn = notes('b5.retention_expiry').length;
  await auto('retention-expiry-warner').run(true);
  ok(
    rn === ctx.kit.adminIds().length && notes('b5.retention_expiry').length === rn,
    'B5-035 admins warned once about the expiring recording',
  );
  const hold = ctx.db
    .t('legal_holds')
    .insert({ sessionId: lastIct, reason: 'test hold for retention warner', placedBy: adm.user?.id || 'x' });
  cfg('retention-expiry-warner', { warnDays: 20 });
  const before = notes('b5.retention_expiry').length;
  ctx.db
    .t('notifications')
    .all()
    .filter(n => n.type === 'b5.retention_expiry')
    .forEach(n => ctx.db.t('notifications').remove(n.id));
  await auto('retention-expiry-warner').run(true);
  ok(notes('b5.retention_expiry').length === 0, 'B5-035 recording under legal hold is not warned about');
  ctx.db.t('legal_holds').update(hold.id, { releasedAt: Date.now() });
  // B5-083 retention overdue (class retention below age) and B5-082 hold gaps
  ctx.db.t('classes').update(kLast.id, { policy: { ...kLast.policy, retentionDays: 1 } });
  const od = (await call(adm.token, 'GET', '/api/v1/b5/governance/retention-overdue')).j;
  ok(
    od.rows.some(r => r.what === 'recordings' && r.count >= 1 && r.daysLate >= 1),
    'B5-083 overdue recording listed with days late',
  );
  const hold2 = ctx.db
    .t('legal_holds')
    .insert({ sessionId: lastIct, reason: 'second test hold for gap check', placedBy: 'x' });
  const od2 = (await call(adm.token, 'GET', '/api/v1/b5/governance/retention-overdue')).j;
  ok(
    !od2.rows.some(r => r.title === kLast.title && r.what === 'recordings'),
    'B5-083 held class is not reported overdue',
  );
  ctx.db.t('recordings').update(rec.id, { state: 'disposed', disposedAt: hold2.createdAt - 1000 });
  const hg = (await call(adm.token, 'GET', '/api/v1/b5/governance/hold-gaps')).j;
  ok(
    hg.rows.some(r => r.title === kLast.title && r.finding.includes('disposed before the hold')),
    'B5-082 late hold detected',
  );
  ctx.db.t('legal_holds').update(hold2.id, { releasedAt: Date.now() });
  // B5-036 material update notifier
  const mat = ctx.db.t('materials').insert({
    sessionId: lastIct,
    title: 'Networking notes',
    status: 'published',
    audience: 'all',
    versions: [
      { v: 1, at: now - 3 * DAY },
      { v: 2, at: now - 3600000 },
    ],
    currentVersion: 2,
    createdBy: 'x',
  });
  await auto('material-update-notifier').run(true);
  const exp = ctx.kit.rosterOf(sLast).filter(u => ctx.db.t('users').get(u).role === 'student').length;
  const mn = notes('b5.material_update').length;
  await auto('material-update-notifier').run(true);
  ok(
    mn === exp && notes('b5.material_update').length === mn,
    `B5-036 ${mn} students told once about version 2`,
  );
  // B5-038 series run-out
  const k3 = ctx.db
    .t('classes')
    .insert({ ...kLast, id: undefined, createdAt: undefined, title: 'Series test' });
  for (let i = 0; i < 3; i++)
    ctx.db.t('sessions').insert({
      classId: k3.id,
      seq: i + 1,
      plannedStart: now - (6 - i) * DAY,
      plannedEnd: now - (6 - i) * DAY + 3600000,
      actualStart: now - (6 - i) * DAY,
      actualEnd: now - (6 - i) * DAY + 3600000,
      status: 'ended',
      substituteLeadId: null,
    });
  await auto('series-run-out-watch').run(true);
  await auto('series-run-out-watch').run(true);
  ok(
    alerts('series.ran_out').filter(a => a.text.includes('Series test')).length === 1,
    'B5-038 run-out alert once for the series with no future class',
  );
  // B5-046 attendance anomaly + B5-047 poor quality
  const kA = ctx.db
    .t('classes')
    .insert({ ...kLast, id: undefined, createdAt: undefined, title: 'Anomaly class' });
  const sA = ctx.db.t('sessions').insert({
    classId: kA.id,
    seq: 1,
    plannedStart: now - 2 * 3600000,
    plannedEnd: now - 3600000,
    actualStart: now - 2 * 3600000,
    actualEnd: now - 3600000,
    status: 'ended',
    substituteLeadId: null,
  });
  for (const u of studs.slice(0, 8)) {
    ctx.db.t('attendance').insert({
      sessionId: sA.id,
      userId: u,
      computed: { attendedMs: 0 },
      technicalStatus: 'absent',
      officialStatus: 'absent',
      state: 'final',
    });
    ctx.db.t('quality').insert({
      sessionId: sA.id,
      userId: u,
      tier: 'poor',
      rttMs: 800,
      lossPct: 9,
      kbps: 90,
      ts: now - 5000000,
    });
    ctx.db.t('quality').insert({
      sessionId: sA.id,
      userId: u,
      tier: 'poor',
      rttMs: 700,
      lossPct: 8,
      kbps: 95,
      ts: now - 4800000,
    });
  }
  await auto('attendance-anomaly-alert').run(true);
  await auto('attendance-anomaly-alert').run(true);
  ok(
    alerts('attendance.anomaly').filter(a => a.sessionId === sA.id).length === 1,
    'B5-046 one anomaly alert for 0% attendance',
  );
  await auto('poor-quality-class-alert').run(true);
  await auto('poor-quality-class-alert').run(true);
  ok(
    alerts('quality.class_poor').filter(a => a.text.includes('Anomaly class')).length === 1,
    'B5-047 one poor-quality alert',
  );
  // B5-033 streak congratulations
  const streakOf = u => {
    let n = 0;
    for (let i = sess.length - 1; i >= 0; i--) {
      const x = st(sess[i], u);
      if (x === 'excused' || x === null || x === 'pending_review') continue;
      if (A.includes(x)) n++;
      else break;
    }
    return n;
  };
  const maxS = Math.max(...studs.map(streakOf));
  const want = studs.filter(u => streakOf(u) === maxS).length;
  cfg('attendance-streak-congrats', { milestones: String(maxS), recentHours: 100000 });
  await auto('attendance-streak-congrats').run(true);
  const sn = notes('b5.streak').filter(n => n.title.startsWith(maxS + ' ')).length;
  await auto('attendance-streak-congrats').run(true);
  ok(
    maxS > 0 && sn >= want && notes('b5.streak').length === notes('b5.streak').length,
    `B5-033 milestone ${maxS}: ${sn} congratulated (≥ ${want} in ICT)`,
  );
  const sn2 = notes('b5.streak').length;
  await auto('attendance-streak-congrats').run(true);
  ok(notes('b5.streak').length === sn2, 'B5-033 rerun silent');
  // B5-034 returnee: expected = (class, student) pairs attended with ≥1 absences immediately before
  cfg('returnee-acknowledgement', { minAbsences: 1, withinHours: 100000 });
  await auto('returnee-acknowledgement').run(true);
  let exp34 = 0;
  for (const co of new Set(
    ctx.db
      .t('classes')
      .all()
      .map(k => k.cohortId),
  )) {
    const ss = ctx.kit.endedSessions({ cohortId: co });
    const us = ctx.kit.cohortUserIds(co).filter(u => ctx.db.t('users').get(u).role === 'student');
    for (let i = 0; i < ss.length; i++)
      for (const u of us) {
        const s0 = ctx.db.t('attendance').find(x => x.sessionId === ss[i].id && x.userId === u);
        if (!s0 || !A.includes(ctx.kit.statusOf(s0))) continue;
        let run = 0;
        for (let j = i - 1; j >= 0; j--) {
          const a = ctx.db.t('attendance').find(x => x.sessionId === ss[j].id && x.userId === u);
          const x = a ? ctx.kit.statusOf(a) : null;
          if (x === 'absent') run++;
          else if (x === 'excused' || x === null) continue;
          else break;
        }
        if (run >= 1) exp34++;
      }
  }
  ok(
    notes('b5.returnee').length === exp34 && exp34 > 0,
    `B5-034 returnee notices ${notes('b5.returnee').length} = ${exp34}`,
  );
  // B5-032 weekly rescue digest
  cfg('trainer-rescue-weekly', { hourFrom: 0, minScore: 1 });
  await auto('trainer-rescue-weekly').run(true);
  const rw = notes('b5.rescue_weekly').length;
  await auto('trainer-rescue-weekly').run(true);
  ok(rw >= 1 && notes('b5.rescue_weekly').length === rw, 'B5-032 one digest per trainer per week');
  // B5-039 enrolled inactivity expected from raw
  cfg('enrolled-inactivity-sweep', { days: 60, minClasses: 2 });
  await auto('enrolled-inactivity-sweep').run(true);
  await auto('enrolled-inactivity-sweep').run(true);
  const inact = alerts('cohort.inactive_students').length;
  let expI = 0;
  for (const co of new Set(
    ctx.db
      .t('classes')
      .all()
      .map(k => k.cohortId),
  )) {
    const ss = ctx.kit.endedSessions({ cohortId: co, since: now - 60 * DAY });
    if (ss.length < 2) continue;
    const us = ctx.kit.cohortUserIds(co).filter(u => ctx.db.t('users').get(u).role === 'student');
    if (us.some(u => !ss.some(s => A.includes(st(s, u))))) expI++;
  }
  ok(inact === expI, `B5-039 inactive-cohort alerts ${inact} = ${expI}`);
  // B5-105 roster change log
  const r1 = await auto('cohort-roster-change-log').run(true);
  const r2 = await auto('cohort-roster-change-log').run(true);
  ok(
    r1.changes === 0 &&
      r2.changes === 0 &&
      ctx.db.t('kv').get('b5roster:' + CO).v.length === ctx.kit.cohortUserIds(CO).length,
    'B5-105 snapshot stored, no phantom changes',
  );
  // ---- student assistant ----
  const q = p => `/api/v1/b5/student/${p}?cohortId=${CO}`;
  const sg = (p, tok = st1.token) => call(tok, 'GET', q(p));
  // B5-059 target planner: formula check
  const nextK = ctx.db
    .t('classes')
    .insert({ ...kLast, id: undefined, createdAt: undefined, title: 'Next test class' });
  const nextS = ctx.db.t('sessions').insert({
    classId: nextK.id,
    seq: 1,
    plannedStart: now + 2 * DAY,
    plannedEnd: now + 2 * DAY + 3600000,
    actualStart: null,
    actualEnd: null,
    status: 'scheduled',
    substituteLeadId: null,
  });
  const tp = (await call(st1.token, 'GET', q('target') + '&target=80')).j;
  const rem = ctx.kit.sessionsWhere(
    (s, c) => c.cohortId === CO && ['draft', 'scheduled'].includes(s.status) && s.plannedStart > Date.now(),
  ).length;
  const M = ctx.kit.matrix({ cohortId: CO });
  const rr = M.rate(me);
  ok(
    tp.remaining === rem &&
      tp.attended === rr.attended &&
      tp.counted === rr.counted &&
      tp.mustAttend === Math.max(0, Math.ceil(0.8 * (rr.counted + rem) - rr.attended)),
    `B5-059 must attend ${tp.mustAttend} of ${rem}`,
  );
  // B5-060 streaks
  const sk = (await sg('streaks')).j;
  let cur = 0,
    best = 0;
  for (const s of sess) {
    const x = st(s, me);
    if (A.includes(x)) {
      cur++;
      best = Math.max(best, cur);
    } else if (x === 'absent') cur = 0;
  }
  ok(sk.current === cur && sk.best === best, `B5-060 streak ${sk.current}/${sk.best}`);
  // B5-061/063/065/068 shape + privacy
  const pu = (await sg('punctuality')).j;
  ok(pu.myAvgMinLate !== undefined || pu.note, 'B5-061 punctuality answers');
  ok(!JSON.stringify(pu).includes('Student 2'), 'B5-061 no classmate names');
  const en = (await sg('engagement')).j;
  ok(
    en.rows.every(r => ['above', 'below', 'same as median'].includes(r.band)),
    'B5-063 engagement rows',
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b5/student/replay-log')).j.unwatchedMissedReplays >= 0,
    'B5-065 replay log',
  );
  const wk = (await call(st1.token, 'GET', '/api/v1/b5/student/week-hours')).j;
  ok(wk.classesNext7d >= 1, 'B5-068 sees next week class');
  // B5-062 next class card
  const nc = (await call(st1.token, 'GET', '/api/v1/b5/student/next-class')).j;
  const upc = ctx.kit
    .visibleSessions(ctx.db.t('users').get(me))
    .filter(x => ['scheduled', 'draft'].includes(x.status) && x.plannedStart > Date.now())
    .sort((a, b) => a.plannedStart - b.plannedStart)[0];
  const upS = ctx.db.t('sessions').get(upc.id);
  ok(
    nc.next &&
      nc.next.startsAt === upS.plannedStart &&
      nc.next.opensAt === upS.plannedStart - ctx.kit.cls(upS).policy.earlyMin * 60000 &&
      nc.next.title === ctx.kit.cls(upS).title,
    'B5-062 earliest upcoming class with its join window',
  );
  ok(upc.plannedStart <= nextS.plannedStart, 'B5-062 the test class is not earlier than the card');
  // B5-064 feedback owed: independent
  const owed = (await call(st1.token, 'GET', '/api/v1/b5/student/feedback-owed')).j;
  const expO = sess.filter(
    s =>
      s.actualEnd >= now - 14 * DAY &&
      A.includes(st(s, me)) &&
      !ctx.db.t('feedback').find(f => f.sessionId === s.id && f.userId === me),
  ).length;
  ok(owed.rows.length === expO, `B5-064 feedback owed ${owed.rows.length} = ${expO}`);
  // B5-066 connection coach: flood with low-bandwidth samples
  for (let i = 0; i < 40; i++)
    ctx.db.t('quality').insert({
      sessionId: lastIct,
      userId: me,
      tier: 'poor',
      rttMs: 400,
      lossPct: 7,
      kbps: 80,
      ts: now - 1000,
    });
  const cc = (await call(st1.token, 'GET', '/api/v1/b5/student/connection-coach')).j;
  ok(
    cc.tips.some(x => x.includes('low-bandwidth')) &&
      cc.tips.some(x => x.includes('Packet loss')) &&
      cc.medianKbps < 250,
    'B5-066 low bandwidth and loss advice',
  );
  // B5-067 requests
  ctx.db.t('disputes').insert({
    sessionId: lastIct,
    userId: me,
    attendanceId: 'x',
    statusAtDispute: 'absent',
    reason: 'I was in class',
    status: 'open',
    routedTo: [],
  });
  const rq = (await call(st1.token, 'GET', '/api/v1/b5/student/requests')).j;
  ok(rq.open >= 1 && rq.rows.some(x => x.kind === 'dispute'), 'B5-067 dispute tracked');
  ok(
    !(await call(st2.token, 'GET', '/api/v1/b5/student/requests')).j.rows.some(
      x => x.detail === 'I was in class',
    ),
    'B5-067 other student cannot see it',
  );
  ok((await call(tr.token, 'GET', q('streaks'))).s === 403, 'B5-060 trainers refused on student routes');
}
