export default async function (T, W) {
  const { ctx, call, ok } = T;
  const { tr, st1, adm, ids } = W;
  const q = ctx.db.t('quizzes').get(ids.quizzes[0]);
  const sid = q.sessionId;
  const at = ctx.db.t('quiz_attempts').where(a => a.quizId === q.id && a.submittedAt);
  const n = at.length;
  const key = x =>
    []
      .concat(x ?? [])
      .map(String)
      .sort()
      .join('|');
  let r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/assess/items?quizId=${q.id}`);
  ok(r.s === 200 && r.j.items.length === 6, 'items: 6 rows');
  const p1 = at.filter(a => key(a.answers.q1) === key(q.questions[0].correct)).length / n;
  ok(
    Math.abs(r.j.items[0].p - Math.round(p1 * 100) / 100) < 0.011,
    `item p matches independent count ${p1.toFixed(2)} vs ${r.j.items[0].p}`,
  );
  ok(
    r.j.items.every(i => i.n === n && (i.disc === null || Math.abs(i.disc) <= 1)),
    'item n and discrimination in range',
  );
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/assess/items`);
  ok(r.s === 403, 'student denied item analysis');
  // KR-20 independently
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/assess/reliability?quizId=${q.id}`);
  const rows = at.map(a => q.questions.map(it => (key(a.answers[it.id]) === key(it.correct) ? 1 : 0)));
  const tot = rows.map(x => x.reduce((a, b) => a + b, 0));
  const m = tot.reduce((a, b) => a + b, 0) / n;
  const v = tot.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1);
  const pq = q.questions.reduce((a, _, j) => {
    const p = rows.reduce((s, x) => s + x[j], 0) / n;
    return a + p * (1 - p);
  }, 0);
  const kr = (6 / 5) * (1 - pq / v);
  ok(
    Math.abs(r.j.quizzes[0].kr20 - Math.round(kr * 100) / 100) < 0.011,
    `KR-20 ${kr.toFixed(3)} vs ${r.j.quizzes[0].kr20}`,
  );
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/assess/distractors?quizId=${q.id}`);
  const per = {};
  for (const o of r.j.options) per[o.qid] = (per[o.qid] || 0) + o.all;
  ok(Object.values(per).every(x => x <= n) && Object.keys(per).length === 6, 'distractor totals ≤ attempts');
  ok(r.j.options.filter(o => o.correct === '✓').length === 6, 'one key per question');
  r = await call(tr.token, 'PUT', `/api/v1/sessions/${sid}/assess/outcomes`, {
    quizId: q.id,
    qid: 'q1',
    outcome: 'Networking',
  });
  ok(r.s === 200 && r.j.outcome === 'networking', 'tag question');
  await call(tr.token, 'PUT', `/api/v1/sessions/${sid}/assess/outcomes`, {
    quizId: q.id,
    qid: 'q2',
    outcome: 'Networking',
  });
  r = await call(tr.token, 'PUT', `/api/v1/sessions/${sid}/assess/outcomes`, {
    quizId: q.id,
    qid: 'q99',
    outcome: 'x',
  });
  ok(r.s === 404, 'unknown question rejected');
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/assess/outcomes`);
  ok(
    r.s === 200 &&
      r.j.outcomes[0]?.outcome === 'networking' &&
      r.j.outcomes[0].students === n &&
      r.j.outcomes[0].questions === 2,
    'mastery per outcome: ' + JSON.stringify(r.j.outcomes[0]),
  );
  r = await call(
    tr.token,
    'GET',
    `/api/v1/sessions/${sid}/assess/reteach?belowPct=101`.replace('101', '100'),
  );
  ok(
    r.s === 200 && r.j.questions.every((x, i, a) => !i || a[i - 1].pct <= x.pct),
    'reteach sorted weakest first',
  );
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/assess/timing`);
  ok(r.s === 200 && Array.isArray(r.j.flagged), 'timing ok');
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/assess/similarity?minShared=2`);
  ok(r.s === 200 && Array.isArray(r.j.pairs), 'similarity ok');
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/assess/distribution?quizId=${q.id}`);
  ok(r.j.quizzes[0].histogram.reduce((a, b) => a + b, 0) === n, 'histogram sums to attempts');
  const mine = ctx.db
    .t('quiz_attempts')
    .find(a => a.quizId === q.id && a.userId === ctx.identity.ensure('ST001').id);
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/assess/distribution?quizId=${q.id}`);
  ok(
    r.s === 200 &&
      (mine ? /rank/.test(r.j.quizzes[0].mine) : true) &&
      !JSON.stringify(r.j).includes('Student 2'),
    'student sees shape + own rank only',
  );
  r = await call(tr.token, 'GET', `/api/v1/b3/assess/gain?cohortId=C2026-ICT`);
  ok(r.s === 200 && r.j.students.length > 5, 'gain rows');
  const g = r.j.students[0];
  ok(
    g.gain === null || Math.abs(g.gain - Math.round(((g.post - g.pre) / (100 - g.pre)) * 100) / 100) < 0.02,
    'normalised gain formula',
  );
  r = await call(st1.token, 'GET', `/api/v1/b3/assess/gain?cohortId=C2026-ICT`);
  ok(r.s === 200 && r.j.students.length <= 1, 'student sees only self in gain');
  r = await call(st1.token, 'GET', `/api/v1/b3/assess/gain?cohortId=C2026-BUS`);
  ok(r.s === 403, 'student blocked from other cohort');
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/assess/boundaries?quizId=${q.id}`);
  ok(
    r.s === 200 && r.j.schemes.length === 2 && r.j.schemes.every(s => s.A + s.B + s.C + s.D + s.E === n),
    'grade schemes cover all attempts',
  );
  r = await call(
    tr.token,
    'GET',
    `/api/v1/sessions/${sid}/assess/boundaries?quizId=${q.id}&a=40&b=50&c=60&d=70`,
  );
  ok(r.s === 400, 'non-descending cuts rejected');
}
