// Independent recomputation of learner-analytics results straight from raw tables.
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { tr, adm, st1, U } = W;
  const co = 'C2026-ICT';
  const raw = () => {
    const ss = ctx.db
      .t('sessions')
      .all()
      .filter(s => s.status === 'ended' && ctx.db.t('classes').get(s.classId).cohortId === co)
      .sort((a, b) => a.plannedStart - b.plannedStart);
    return ss;
  };
  const status = (s, u) =>
    ctx.db.t('attendance').find(a => a.sessionId === s.id && a.userId === u)?.officialStatus || null;
  const att = st => ['present', 'late', 'left_early'].includes(st),
    cnt = st => att(st) || st === 'absent';
  const students = ctx.portal.cohortMembers(co).map(e => U(e).id);
  const pear = (x, y) => {
    const n = x.length,
      mx = x.reduce((a, b) => a + b) / n,
      my = y.reduce((a, b) => a + b) / n;
    let a = 0,
      b = 0,
      c = 0;
    for (let i = 0; i < n; i++) {
      a += (x[i] - mx) * (y[i] - my);
      b += (x[i] - mx) ** 2;
      c += (y[i] - my) ** 2;
    }
    return a / Math.sqrt(b * c);
  };
  // B4-001
  const sess = raw(),
    sids = new Set(sess.map(s => s.id));
  const xs = [],
    ys = [];
  for (const u of students) {
    let a = 0,
      n = 0;
    for (const s of sess) {
      const st = status(s, u);
      if (att(st)) {
        a++;
        n++;
      } else if (st === 'absent') n++;
    }
    const qa = ctx.db
      .t('quiz_attempts')
      .all()
      .filter(q => q.userId === u && q.submittedAt && sids.has(q.sessionId));
    if (!n || !qa.length) continue;
    xs.push((100 * a) / n);
    ys.push(qa.reduce((s, q) => s + (100 * q.score) / q.max, 0) / qa.length);
  }
  const c1 = (await call(tr.token, 'GET', '/api/v1/b4/learners/attendance-quiz?cohortId=' + co)).j;
  ok(
    c1.n === xs.length && Math.abs(c1.r - pear(xs, ys)) < 0.01,
    `B4-001 r matches independent Pearson (${c1.r} vs ${pear(xs, ys).toFixed(3)}, n ${c1.n}/${xs.length})`,
  );
  const own = (await call(st1.token, 'GET', '/api/v1/b4/learners/attendance-quiz?cohortId=' + co)).j;
  ok(own.points.length <= 1, 'B4-001 student sees at most their own point');
  const oth = await call(st1.token, 'GET', '/api/v1/b4/learners/quadrants?cohortId=' + co);
  ok(oth.s === 403, 'B4-002 quadrants are staff-only');
  // B4-003 volatility
  const vol = (await call(tr.token, 'GET', '/api/v1/b4/learners/volatility?cohortId=' + co)).j.students;
  let okv = 0,
    tot = 0;
  for (const u of students) {
    const seq = sess
      .map(s => status(s, u))
      .filter(cnt)
      .map(att);
    if (seq.length < 2) continue;
    let f = 0;
    for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1]) f++;
    const row = vol.find(r => r.name === ctx.kit.userName(u));
    tot++;
    if (row && row.flips === f && row.counted === seq.length) okv++;
  }
  ok(tot > 5 && okv === tot, `B4-003 flips match independent count for all ${tot} students (${okv})`);
  const me = (await call(st1.token, 'GET', '/api/v1/b4/learners/volatility?cohortId=' + co)).j.students;
  ok(
    me.length <= 1 && (!me[0] || me[0].name === ctx.kit.userName(U('ST001').id)),
    'B4-003 student sees only own row',
  );
  // B4-006 comebacks
  let exp = 0;
  for (const u of students) {
    let run = 0;
    for (const s of sess) {
      const st = status(s, u);
      if (!cnt(st)) continue;
      if (st === 'absent') {
        run++;
        continue;
      }
      if (run >= 2) exp++;
      run = 0;
    }
    if (run >= 2) exp++;
  }
  const cb = (await call(tr.token, 'GET', '/api/v1/b4/learners/comebacks?cohortId=' + co + '&k=2')).j.items;
  ok(cb.length === exp, `B4-006 comeback items ${cb.length} = independent ${exp}`);
  // B4-010 retention first point
  const ever = new Set();
  for (const s of sess) for (const u of students) if (att(status(s, u))) ever.add(u);
  const first = sess[0];
  const nfirst = [...ever].filter(u => att(status(first, u))).length;
  const rc = (await call(tr.token, 'GET', '/api/v1/b4/learners/retention-curve?cohortId=' + co)).j;
  ok(
    rc.everAttended === ever.size && rc.series[0].attended === nfirst,
    `B4-010 retention first class ${rc.series[0].attended}/${ever.size}`,
  );
  // B4-011 overrun: seed gives actual 3 500 000 ms vs planned 3 600 000 → −1.7 min
  const ov = (await call(tr.token, 'GET', '/api/v1/b4/learners/overruns?cohortId=' + co)).j.rows;
  ok(
    ov.length && ov.every(r => Math.abs(r.meanOverrunMin + 1.7) < 0.06 && r.overPct === 0),
    'B4-011 overrun = −1.7 min for seeded classes',
  );
  // B4-013 benchmark: percentiles in 0..100 and student sees one row
  const bm = (await call(st1.token, 'GET', '/api/v1/b4/learners/benchmark?cohortId=' + co)).j;
  ok(
    bm.rows.length === 1 && bm.rows[0].attendance >= 0 && bm.rows[0].attendance <= 100,
    'B4-013 student benchmark is a single percentile row',
  );
  // B4-016 holiday groups cover every counted record
  const hb = (await call(tr.token, 'GET', '/api/v1/b4/learners/holiday-bridge?cohortId=' + co)).j;
  const recs = sess.reduce(
    (a, s) =>
      a +
      ctx.db
        .t('attendance')
        .all()
        .filter(x => x.sessionId === s.id && cnt(x.officialStatus)).length,
    0,
  );
  ok(hb.groups[0].records + hb.groups[1].records === recs, `B4-016 groups cover all ${recs} counted records`);
  // B4-018 baseline = overall rate (admin only)
  const te = await call(tr.token, 'GET', '/api/v1/b4/learners/trainer-effect');
  ok(te.s === 403, 'B4-018 trainer effect is admin-only');
  const tea = (await call(adm.token, 'GET', '/api/v1/b4/learners/trainer-effect')).j;
  const all = ctx.db
    .t('sessions')
    .all()
    .filter(s => s.status === 'ended');
  let a = 0,
    n = 0;
  for (const s of all)
    for (const x of ctx.db
      .t('attendance')
      .all()
      .filter(x => x.sessionId === s.id)) {
      if (att(x.officialStatus)) {
        a++;
        n++;
      } else if (x.officialStatus === 'absent') n++;
    }
  ok(
    Math.abs(tea.baselinePct - (100 * a) / n) < 0.1,
    `B4-018 baseline ${tea.baselinePct} = independent ${((100 * a) / n).toFixed(1)}`,
  );
  // B4-012 timeline for a student
  const tl = (await call(st1.token, 'GET', '/api/v1/b4/learners/timeline?cohortId=' + co)).j;
  ok(
    tl.rows.length === sess.length && tl.rows.every(r => typeof r.status === 'string'),
    'B4-012 timeline has one row per ended class',
  );
  const tlx = await call(st1.token, 'GET', '/api/v1/b4/learners/timeline?cohortId=C2026-BUS');
  ok(tlx.s === 403, 'B4-012 student cannot read a cohort they are not enrolled in');
}
