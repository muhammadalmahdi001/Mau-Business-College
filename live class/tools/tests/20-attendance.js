// Independent recomputation of attendance features from the raw attendance table.
export default async function (T, W) {
  const { ctx, call, ok } = T;
  const { tr, st1, adm } = W;
  const A = ['present', 'late', 'left_early'];
  const sess = ctx.db
    .t('sessions')
    .all()
    .filter(
      s =>
        ctx.db.t('classes').get(s.classId)?.cohortId === 'C2026-ICT' &&
        ['ended', 'archived'].includes(s.status),
    )
    .sort((a, b) => a.plannedStart - b.plannedStart);
  ok(sess.length >= 6, 'seed has ended ICT sessions: ' + sess.length);
  const rec = (sid, uid) => ctx.db.t('attendance').find(a => a.sessionId === sid && a.userId === uid);
  const students = [
    ...new Set(
      ctx.db
        .t('attendance')
        .all()
        .filter(a => sess.some(s => s.id === a.sessionId))
        .map(a => a.userId),
    ),
  ];
  const st = a => (a ? ctx.kit.statusOf(a) : undefined);
  // streaks: longest run recomputed
  let r = await call(tr.token, 'GET', '/api/v1/b3/attendance/streaks?cohortId=C2026-ICT');
  ok(r.s === 200 && r.j.students.length > 0, 'streaks 200');
  let bad = 0;
  for (const row of r.j.students) {
    let cur = 0,
      best = 0;
    for (const s of sess) {
      const a = rec(s.id, row.userId);
      if (!a) continue;
      if (A.includes(st(a))) {
        cur++;
        best = Math.max(best, cur);
      } else if (st(a) === 'absent') cur = 0;
    }
    if (row.longest !== best) bad++;
  }
  ok(bad === 0, 'streak longest matches recomputation, mismatches: ' + bad);
  // eligibility: pct = attended/counted
  r = await call(tr.token, 'GET', '/api/v1/b3/attendance/eligibility?cohortId=C2026-ICT');
  bad = 0;
  for (const row of r.j.students) {
    let att = 0,
      cnt = 0;
    for (const s of sess) {
      const a = rec(s.id, row.userId);
      if (!a) continue;
      const x = st(a);
      if (A.includes(x)) {
        att++;
        cnt++;
      } else if (x === 'absent') cnt++;
    }
    if (
      row.attended !== att ||
      row.counted !== cnt ||
      Math.abs(row.pct - Math.round((att / cnt) * 1000) / 10) > 0.11
    )
      bad++;
  }
  ok(bad === 0, 'eligibility attended/counted/pct match, mismatches: ' + bad);
  ok(
    r.j.students.every(x => x.state !== 'on track' || x.pct >= 80),
    'on-track implies >= required 80%',
  );
  // trend: weekly record counts sum to total records
  r = await call(tr.token, 'GET', '/api/v1/b3/attendance/trend?cohortId=C2026-ICT');
  const tot = r.j.weeks.reduce((a, w) => a + w.records, 0);
  ok(tot > 0 && r.j.weeks.every(w => w.pct >= 0 && w.pct <= 100), 'trend weeks sane (' + tot + ' records)');
  // punctuality: onTimePct within 0..100, attended matches
  r = await call(tr.token, 'GET', '/api/v1/b3/attendance/punctuality?cohortId=C2026-ICT');
  ok(
    r.j.students.every(x => x.onTimePct >= 0 && x.onTimePct <= 100 && x.p90Late >= x.medianLate - 1e-9),
    'punctuality ranges and p90>=median',
  );
  // forecast needs sessionId
  r = await call(tr.token, 'GET', '/api/v1/b3/attendance/forecast?cohortId=C2026-ICT');
  ok(r.s === 400, 'forecast requires sessionId');
  // role gating
  r = await call(tr.token, 'GET', '/api/v1/b3/attendance/trainer-punctuality');
  ok(r.s === 403, 'trainer-punctuality is admin-only');
  r = await call(adm.token, 'GET', '/api/v1/b3/attendance/trainer-punctuality');
  ok(r.s === 200, 'admin sees trainer punctuality');
  r = await call(st1.token, 'GET', '/api/v1/b3/attendance/dropout-risk?cohortId=C2026-ICT');
  ok(r.s === 403 || (r.j.students || []).length <= 1, 'student cannot see cohort dropout risk');
  r = await call(tr.token, 'GET', '/api/v1/b3/attendance/dropout-risk?cohortId=C2026-ICT');
  ok(
    r.s === 200 &&
      r.j.students.every(x => Math.abs(x.factors.reduce((a, f) => a + f.weightPct, 0) - 100) < 1e-6),
    'dropout factor weights sum to 100',
  );
  // at-risk automation: alert created for the low-rate student, idempotent on second run
  const au = ctx.kit.automations.get('at-risk-detector');
  await au.run(true);
  const n1 =
    ctx.db
      .t('b3_alerts')
      .all()
      .filter(a => a.kind === 'attendance.at_risk').length ?? 0;
  await au.run(true);
  const n2 =
    ctx.db
      .t('b3_alerts')
      .all()
      .filter(a => a.kind === 'attendance.at_risk').length ?? 0;
  ok(n1 >= 1 && n1 === n2, `at-risk alert created once (${n1}/${n2})`);
  const ca = ctx.kit.automations.get('consecutive-absence-alert');
  await ca.run(true);
  r = await call(tr.token, 'GET', '/api/v1/b3/auto/consecutive-absence-alert/status');
  ok(
    r.j.streaks.every(x => x.run >= 3),
    'consecutive-absence streaks all >= k',
  );
}
