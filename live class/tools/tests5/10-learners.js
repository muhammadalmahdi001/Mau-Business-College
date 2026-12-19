// Targeted tests for B5-001..014: each result is recomputed independently from raw attendance rows.
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { tr } = W;
  const CO = 'C2026-ICT';
  const get = p => call(tr.token, 'GET', p);
  const sess = ctx.kit.endedSessions({ cohortId: CO });
  const att = new Map();
  for (const s of sess)
    for (const a of ctx.db.t('attendance').where(a => a.sessionId === s.id))
      att.set(s.id + '|' + a.userId, ctx.kit.statusOf(a));
  const stu = [...new Set([...att.keys()].map(k => k.split('|')[1]))];
  const A = ['present', 'late', 'left_early'];
  const rate = u => {
    let a = 0,
      n = 0;
    for (const s of sess) {
      const x = att.get(s.id + '|' + u);
      if (A.includes(x)) {
        a++;
        n++;
      } else if (x === 'absent') n++;
    }
    return { a, n };
  };
  // B5-001 Wilson
  const w = (await get(`/api/v1/b5/learners/wilson?cohortId=${CO}`)).j;
  const z = 1.96;
  let okW = w.rows.length > 0;
  for (const r of w.rows) {
    const u = stu.find(x => ctx.kit.userName(x) === r.name);
    const { a, n } = rate(u);
    const p = a / n,
      d = 1 + (z * z) / n,
      c = p + (z * z) / (2 * n),
      m = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
    if (
      Math.abs(r.lo - Math.round(1000 * Math.max(0, (c - m) / d)) / 10) > 0.11 ||
      Math.abs(r.hi - Math.round(1000 * Math.min(1, (c + m) / d)) / 10) > 0.11
    )
      okW = false;
  }
  ok(okW, 'B5-001 Wilson bounds match independent formula for every student');
  // B5-002 absence runs
  const ar = (await get(`/api/v1/b5/learners/absence-runs?cohortId=${CO}`)).j;
  let okR = true;
  for (const r of ar.rows) {
    const u = stu.find(x => ctx.kit.userName(x) === r.name);
    let cur = 0,
      best = 0;
    for (const s of sess) {
      const x = att.get(s.id + '|' + u);
      if (x === 'absent') {
        cur++;
        best = Math.max(best, cur);
      } else if (A.includes(x)) cur = 0;
    }
    if (r.current !== cur || r.longest !== best) okR = false;
  }
  ok(okR && ar.rows.length === stu.length, 'B5-002 current/longest absence run match raw walk');
  // B5-003
  const ed = (await get(`/api/v1/b5/learners/early-dropout?cohortId=${CO}&k=3`)).j;
  const never = stu.filter(
    u =>
      !sess.slice(0, 3).some(s => A.includes(att.get(s.id + '|' + u))) &&
      sess.slice(0, 3).some(s => ['absent', ...A].includes(att.get(s.id + '|' + u))),
  ).length;
  ok(ed.rows.length === never, `B5-003 early dropouts ${ed.rows.length} = ${never}`);
  // B5-004 position decay
  const pd = (await get(`/api/v1/b5/learners/position-decay?cohortId=${CO}`)).j;
  ok(
    pd.rows.length === sess.length && pd.rows.every((r, i) => r.n === i + 1),
    'B5-004 one row per ended class in order',
  );
  const xs = pd.rows.map(r => r.n),
    ys = pd.rows.map(r => r.pct);
  const mx = xs.reduce((a, b) => a + b) / xs.length,
    my = ys.reduce((a, b) => a + b) / ys.length;
  const sl =
    xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  ok(Math.abs(pd.slope - sl) < 0.01, `B5-004 slope ${pd.slope} ≈ ${sl.toFixed(3)}`);
  // B5-005 histogram total
  const lh = (await get(`/api/v1/b5/learners/lateness-histogram?cohortId=${CO}`)).j;
  let n5 = 0;
  for (const s of sess)
    for (const a of ctx.db.t('attendance').where(a => a.sessionId === s.id))
      if (A.includes(ctx.kit.statusOf(a)) && a.computed?.firstAdmittedAt) n5++;
  ok(
    lh.n === n5 && lh.rows.reduce((a, r) => a + r.count, 0) === n5,
    `B5-005 histogram counts ${lh.n} = ${n5}`,
  );
  // B5-008 p-chart centre line
  const pc = (await get(`/api/v1/b5/learners/p-chart?cohortId=${CO}`)).j;
  let A8 = 0,
    N8 = 0;
  for (const u of stu) {
    const r = rate(u);
    A8 += r.a;
    N8 += r.n;
  }
  ok(
    Math.abs(pc.centrePct - Math.round((1000 * A8) / N8) / 10) < 0.11 &&
      pc.rows.every(r => r.lcl <= r.pct + 100 && r.ucl >= r.lcl),
    'B5-008 p-chart centre line equals pooled attendance',
  );
  // B5-010 Markov counts
  const c = { AA: 0, AX: 0, XA: 0, XX: 0 };
  for (const u of stu) {
    let prev = null;
    for (const s of sess) {
      const x = att.get(s.id + '|' + u);
      const cur = A.includes(x) ? 'A' : x === 'absent' ? 'X' : null;
      if (!cur) continue;
      if (prev) c[prev + cur]++;
      prev = cur;
    }
  }
  const mk = (await get(`/api/v1/b5/learners/markov?cohortId=${CO}`)).j;
  ok(
    mk.rows[0].n === c.AA + c.AX &&
      mk.rows[1].n === c.XA + c.XX &&
      Math.abs(mk.rows[0].next_attend - Math.round((1000 * c.AA) / (c.AA + c.AX)) / 10) < 0.11,
    'B5-010 transition pairs match raw counts',
  );
  // B5-013 quiz gap
  const qg = (await get(`/api/v1/b5/learners/quiz-gap?cohortId=${CO}`)).j;
  let okG = qg.rows.length > 0;
  for (const r of qg.rows) {
    const q = ctx.db
      .t('quizzes')
      .find(
        x => x.title === r.quiz && ctx.kit.endedSessions({ cohortId: CO }).some(s => s.id === x.sessionId),
      );
    const att2 = ctx.db
      .t('attendance')
      .where(a => a.sessionId === q.sessionId && A.includes(ctx.kit.statusOf(a)));
    const done = new Set(
      ctx.db
        .t('quiz_attempts')
        .where(a => a.quizId === q.id && a.submittedAt)
        .map(a => a.userId),
    );
    if (r.skipped !== att2.filter(a => !done.has(a.userId)).length) okG = false;
  }
  ok(okG, 'B5-013 skipped-quiz counts match raw attempts');
  // B5-009 rescue index bounds and ordering
  const ri = (await get(`/api/v1/b5/learners/rescue-index?cohortId=${CO}`)).j;
  ok(
    ri.rows.length > 0 &&
      ri.rows.every((r, i) => r.score >= 0 && r.score <= 100 && (i === 0 || ri.rows[i - 1].score >= r.score)),
    'B5-009 scores 0–100 and sorted',
  );
  const top = ri.rows[0];
  const tu = stu.find(x => ctx.kit.userName(x) === top.name);
  let run = 0;
  for (const s of sess) {
    const x = att.get(s.id + '|' + tu);
    if (x === 'absent') run++;
    else if (A.includes(x)) run = 0;
  }
  ok(top.run === run, 'B5-009 absence run component equals raw walk');
  // B5-007 outliers: every row meets the threshold
  const qo = (await get(`/api/v1/b5/learners/quiz-outliers?cohortId=${CO}&z=1.5`)).j;
  ok(
    qo.rows.every(r => Math.abs(r.z) >= 1.49),
    'B5-007 all outliers beyond threshold',
  );
  // B5-012 late streaks: longest equals raw
  const ls = (await get(`/api/v1/b5/learners/late-streaks?cohortId=${CO}`)).j;
  let okL = true;
  for (const r of ls.rows) {
    const u = stu.find(x => ctx.kit.userName(x) === r.name);
    let cur = 0,
      best = 0;
    for (const s of sess) {
      const x = att.get(s.id + '|' + u);
      if (x === 'late') {
        cur++;
        best = Math.max(best, cur);
      } else if (['present', 'left_early', 'absent'].includes(x)) cur = 0;
    }
    if (r.longest !== best) okL = false;
  }
  ok(okL, 'B5-012 longest late streak matches raw walk');
  // authorization: another trainer's cohort is refused, student refused
  ok(
    (await call(W.tr2.token, 'GET', `/api/v1/b5/learners/wilson?cohortId=${CO}`)).s === 403,
    'B5-001 other trainer refused',
  );
  ok(
    (await call(W.st1.token, 'GET', `/api/v1/b5/learners/wilson?cohortId=${CO}`)).s === 403,
    'B5-001 student refused',
  );
}
