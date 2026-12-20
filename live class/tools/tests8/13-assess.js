// Known-answer tests for B8-029..B8-042 (assessment & competency) on quizzes whose answers are written by the test.
import { mkClass, mkAtt, ended, mkQuiz, YEAR, HOUR, DAY } from '../lib/mk8.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, tr2, st1 } = W;
  const A = p => call(adm.token, 'GET', p);
  const R = p => call(tr.token, 'GET', p);
  const q = o => '?' + new URLSearchParams(o);
  const EX = i => 'ST' + String(i + 1).padStart(3, '0');
  const uid = e => ctx.identity.ensure(e).id;
  const nm = e => ctx.kit.userName(uid(e));
  const Y = YEAR(12);
  const cls = mkClass(ctx, { title: 'B8 assess' });
  const day = n => ended(ctx, cls, Y + n * DAY + 9 * HOUR);
  // B8-029 matrix (rows = students, columns = items)
  const M = [
    [1, 1, 1, 1],
    [1, 1, 1, 0],
    [1, 1, 0, 0],
    [1, 1, 0, 0],
    [1, 0, 1, 0],
    [1, 0, 0, 0],
    [1, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  const Q1 = mkQuiz(ctx, cls, day(0), {
    title: 'prox',
    students: M.map((_, i) => EX(i)),
    answers: (i, j) => (M[i][j] ? ['o1'] : ['o2']),
  });
  const px = (await A('/api/v1/b8/assess/prox' + q({ quizId: Q1.q.id }))).j;
  const N = 8,
    L = 4;
  const col = j => M.reduce((s, r) => s + r[j], 0);
  const xi = [0, 1, 2, 3].map(j =>
    Math.log((N - Math.min(Math.max(col(j), 0.5), N - 0.5)) / Math.min(Math.max(col(j), 0.5), N - 0.5)),
  );
  const yn = M.map(r => {
    const s = Math.min(
      Math.max(
        r.reduce((a, b) => a + b),
        0.5,
      ),
      L - 0.5,
    );
    return Math.log(s / (L - s));
  });
  const mean = a => a.reduce((x, y) => x + y) / a.length,
    vr = a => a.reduce((s, v) => s + (v - mean(a)) ** 2, 0) / (a.length - 1);
  const den = 1 - (vr(yn) * vr(xi)) / 8.35;
  const Xf = Math.sqrt((1 + vr(yn) / 2.89) / den),
    Yf = Math.sqrt((1 + vr(xi) / 2.89) / den);
  const wantDiff = xi.map(v => Xf * (v - mean(xi))),
    wantAb = yn.map(v => Yf * v);
  const gotAb = n => px.rows.find(x => x.name === nm(EX(n))).ability;
  ok(
    M.every((_, i) => Math.abs(gotAb(i) - Math.round(wantAb[i] * 100) / 100) < 0.011) &&
      px.items[0].id === 'q4' &&
      Math.abs(px.items[0].difficulty - Math.round(wantDiff[3] * 100) / 100) < 0.011 &&
      gotAb(0) > gotAb(4) &&
      gotAb(4) > gotAb(7),
    'B8-029 abilities and difficulties equal the independently coded PROX values (hardest item q4)',
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b8/assess/prox?quizId=' + Q1.q.id)).s === 403,
    'B8-029 student refused',
  );
  // B8-030
  const mq = [
    {
      id: 'm1',
      text: 'Pick two',
      type: 'multi',
      options: ['a', 'b', 'c', 'd'].map(id => ({ id, text: id })),
      correct: ['a', 'b'],
      points: 2,
    },
    {
      id: 'm2',
      text: 'Pick one',
      type: 'single',
      options: [
        { id: 'o1', text: 'x' },
        { id: 'o2', text: 'y' },
        { id: 'o3', text: 'z' },
      ],
      correct: ['o1'],
      points: 1,
    },
  ];
  const pick = [
    [['a', 'b'], ['o1']],
    [['a'], ['o1']],
    [['a', 'c'], ['o2']],
  ];
  const Q2 = mkQuiz(ctx, cls, day(1), {
    title: 'multi',
    students: ['ST001', 'ST002', 'ST003'],
    questions: mq,
    answers: (i, j) => pick[i][j],
  });
  let r = (await R('/api/v1/b8/assess/multiselect-audit' + q({ quizId: Q2.q.id, passPct: 60 }))).j;
  const g = n => r.rows.find(x => x.name === nm(n));
  ok(
    g('ST001').strict === 100 &&
      g('ST002').strict === 33.3 &&
      g('ST002').partial === 66.7 &&
      g('ST002').proportional === 83.3 &&
      g('ST003').strict === 0 &&
      g('ST003').partial === 0 &&
      g('ST003').proportional === 33.3 &&
      g('ST002').flips === 'partial, proportional' &&
      g('ST003').flips === '—',
    'B8-030 hand-worked marks under three rules and pass flips: ' + JSON.stringify(r.rows),
  );
  // B8-031
  const wrongKey = (i, j) => (j === 0 ? (i < 4 ? ['o2'] : ['o1']) : ['o1']);
  const Q3 = mkQuiz(ctx, cls, day(2), {
    title: 'remark',
    students: [0, 1, 2, 3, 4, 5].map(EX),
    answers: wrongKey,
  });
  r = (
    await R(
      '/api/v1/b8/assess/remark/preview' +
        q({ quizId: Q3.q.id, questionId: 'q1', correct: 'o2', passPct: 80 }),
    )
  ).j;
  ok(
    r.rows.filter(x => x.before !== x.after).length === 6 && r.rows.filter(x => x.flip).length >= 2,
    'B8-031 preview: everyone changes (4 gain, 2 lose); pass flips counted: ' + r.summary,
  );
  ok(
    (
      await call(tr2.token, 'POST', '/api/v1/b8/assess/remark/apply', {
        quizId: Q3.q.id,
        questionId: 'q1',
        correct: ['o2'],
      })
    ).s === 403,
    'B8-031 other trainer refused',
  );
  const ap = (
    await call(tr.token, 'POST', '/api/v1/b8/assess/remark/apply', {
      quizId: Q3.q.id,
      questionId: 'q1',
      correct: ['o2'],
    })
  ).j.result;
  const sc = e => ctx.db.t('quiz_attempts').find(a => a.quizId === Q3.q.id && a.userId === uid(e)).score;
  ok(
    ap.changed === 6 &&
      sc('ST001') === 4 &&
      sc('ST005') === 3 &&
      ctx.db.t('quizzes').get(Q3.q.id).keyHistory.length === 1,
    'B8-031 applied: those who chose o2 now 4/4, others 3/4, history kept',
  );
  const ap2 = (
    await call(tr.token, 'POST', '/api/v1/b8/assess/remark/apply', {
      quizId: Q3.q.id,
      questionId: 'q1',
      correct: ['o2'],
    })
  ).j.result;
  ok(
    ap2.changed === 0 && ctx.db.t('quizzes').get(Q3.q.id).keyHistory.length === 1,
    'B8-031 same key again changes nothing',
  );
  ok(
    (
      await call(
        tr.token,
        'GET',
        '/api/v1/b8/assess/remark/preview' + q({ quizId: Q3.q.id, questionId: 'q1', correct: 'zz' }),
      )
    ).s === 400,
    'B8-031 unknown option refused',
  );
  // B8-032 / 039 shared quiz: 10 students, items: all right, strong right, weak right (negative), 70%
  const R32 = [
    i => 1,
    i => (i < 5 ? 1 : 0),
    i => (i >= 5 ? 1 : 0),
    i => (i < 7 ? 1 : 0),
    i => (i < 6 ? 1 : 0),
    i => (i < 4 ? 1 : 0),
  ];
  const Q4 = mkQuiz(ctx, cls, day(3), {
    title: 'retire',
    qs: 6,
    students: Array.from({ length: 10 }, (_, i) => EX(i)),
    answers: (i, j) => (R32[j](i) ? ['o1'] : ['o2']),
  });
  r = (await A('/api/v1/b8/assess/retire-items')).j;
  const mine32 = r.rows.filter(x => x.quiz === 'retire');
  ok(
    mine32.length === 2 &&
      mine32.some(x => x.text.startsWith('Question 1') && x.reason === 'almost everyone right') &&
      mine32.some(x => x.text.startsWith('Question 3') && /discrimination ≤ 0/.test(x.reason)),
    'B8-032 the all-right item and the negative-discrimination item retired, the other two kept: ' +
      JSON.stringify(mine32),
  );
  // B8-033
  const Q5 = mkQuiz(ctx, cls, day(4), {
    title: 'grades',
    students: [0, 1, 2, 3, 4].map(EX),
    answers: (i, j) => (j < 4 - i ? ['o1'] : ['o2']),
  });
  r = (await R('/api/v1/b8/assess/grade-scale' + q({ quizId: Q5.q.id }))).j;
  ok(
    r.rows.map(x => x.grade).join() === 'Distinction,Credit,Pass,Refer,Refer' && r.distribution.Refer === 2,
    'B8-033 100/75/50/25/0 → default grades: ' + r.rows.map(x => x.grade),
  );
  ok(
    (
      await R(
        '/api/v1/b8/assess/grade-scale' +
          q({ quizId: Q5.q.id, scale: '[{"min":10,"grade":"A"},{"min":5,"grade":"B"}]' }),
      )
    ).s === 400,
    'B8-033 scale without a 0 band refused',
  );
  r = (
    await R(
      '/api/v1/b8/assess/grade-scale' +
        q({ quizId: Q5.q.id, scale: '[{"min":0,"grade":"NYC"},{"min":60,"grade":"C"}]' }),
    )
  ).j;
  ok(
    r.rows.map(x => x.grade).join() === 'C,C,NYC,NYC,NYC',
    'B8-033 custom two-band scale (order-independent)',
  );
  // B8-034 ties: scores 4,4,3,2,2 of 4
  const sc34 = [4, 4, 3, 2, 2];
  const Q6 = mkQuiz(ctx, cls, day(5), {
    title: 'ranks',
    students: [0, 1, 2, 3, 4].map(EX),
    answers: (i, j) => (j < sc34[i] ? ['o1'] : ['o2']),
  });
  r = (await A('/api/v1/b8/assess/percentile' + q({ quizId: Q6.q.id }))).j;
  ok(
    r.rows.map(x => x.rank).join() === '1,1,2,3,3' &&
      r.rows.map(x => x.percentile).join() === '80,80,50,20,20',
    'B8-034 dense ranks 1,1,2,3,3 and mid-rank percentiles 80,80,50,20,20',
  );
  const me = (await call(st1.token, 'GET', '/api/v1/b8/assess/percentile' + q({ quizId: Q6.q.id }))).j;
  ok(
    me.rows.length === 1 && me.rows[0].name === 'You' && me.rows[0].percentile === 80,
    'B8-034 student sees only own result',
  );
  ok(
    (
      await call(
        (await t.login('ST020')).token,
        'GET',
        '/api/v1/b8/assess/percentile' + q({ quizId: Q6.q.id }),
      )
    ).s === 404,
    'B8-034 no attempt → 404',
  );
  // B8-035
  const secs = [600, 620, 580, 590, 610, 600, 20, 20];
  const Q7 = mkQuiz(ctx, cls, day(6), {
    title: 'rush',
    students: Array.from({ length: 8 }, (_, i) => EX(i)),
    secs: i => secs[i],
    answers: (i, j) => (i === 6 ? ['o1'] : i === 7 ? ['o2'] : j < 2 ? ['o1'] : ['o2']),
  });
  r = (await A('/api/v1/b8/assess/rush-answers' + q({ quizId: Q7.q.id }))).j;
  ok(
    r.rows.length === 1 && r.rows[0].name === nm('ST007') && r.rows[0].seconds === 20,
    'B8-035 only the fast high scorer flagged (fast low scorer not): ' + JSON.stringify(r.rows),
  );
  // B8-036 independent regression over the student’s own graded quizzes
  const u1 = uid('ST001');
  for (const [k, p] of [50, 60, 55, 70, 65].entries())
    ctx.db.t('quiz_attempts').insert({
      quizId: 'x' + k,
      sessionId: 'x',
      userId: u1,
      score: p,
      max: 100,
      startedAt: 1,
      submittedAt: Date.UTC(2099, 0, 1 + k),
    });
  const ys = ctx.db
    .t('quiz_attempts')
    .where(
      a =>
        a.userId === u1 && a.submittedAt && a.max > 0 && ctx.db.t('quizzes').get(a.quizId)?.kind !== 'quick',
    )
    .sort((a, b) => a.submittedAt - b.submittedAt)
    .map(a => (100 * a.score) / a.max);
  const n = ys.length,
    mx = (n + 1) / 2,
    my = ys.reduce((a, b) => a + b) / n;
  let sxx = 0,
    sxy = 0;
  ys.forEach((y, i) => {
    sxx += (i + 1 - mx) ** 2;
    sxy += (i + 1 - mx) * (y - my);
  });
  const b = sxy / sxx,
    a0 = my - b * mx;
  r = (await call(st1.token, 'GET', '/api/v1/b8/assess/score-trend')).j.result;
  ok(
    r.quizzes === n &&
      Math.abs(r.slopePerQuiz - Math.round(b * 100) / 100) < 0.011 &&
      Math.abs(r.projectedNext - Math.min(100, Math.max(0, Math.round((a0 + b * (n + 1)) * 10) / 10))) <
        0.11 &&
      r.intervalLow <= r.projectedNext &&
      r.projectedNext <= r.intervalHigh,
    `B8-036 slope ${b.toFixed(2)} and projection match independent least squares over ${n} quizzes: ` +
      JSON.stringify(r),
  );
  // B8-037 independent z-score for this cohort
  const gains = [];
  for (const x of ctx.kit.cohortUserIds('C2026-ICT').filter(u => ctx.kit.user(u)?.role === 'student')) {
    const y = ctx.db
      .t('quiz_attempts')
      .where(
        a =>
          a.userId === x && a.submittedAt && a.max > 0 && ctx.db.t('quizzes').get(a.quizId)?.kind !== 'quick',
      )
      .sort((a, b) => a.submittedAt - b.submittedAt)
      .map(a => (100 * a.score) / a.max);
    if (y.length >= 6)
      gains.push([x, y.slice(-3).reduce((a, b) => a + b) / 3 - y.slice(0, 3).reduce((a, b) => a + b) / 3]);
  }
  const gm = gains.reduce((s, [, g]) => s + g, 0) / gains.length,
    gs = Math.sqrt(gains.reduce((s, [, g]) => s + (g - gm) ** 2, 0) / (gains.length - 1));
  r = (await R('/api/v1/b8/assess/growth-index?cohortId=C2026-ICT')).j;
  const probe = gains[0];
  const prow = r.rows.find(x => x.name === ctx.kit.userName(probe[0]));
  ok(
    r.rows.length === gains.length &&
      Math.abs(prow.z - Math.round((100 * (probe[1] - gm)) / gs) / 100) < 0.011,
    `B8-037 ${gains.length} students; z of one student matches independent value ${((probe[1] - gm) / gs).toFixed(2)}`,
  );
  // B8-038
  const zebra = [
    'Zebra crossing rule?',
    'zebra  CROSSING rule',
    'Zebra crossing rule!!',
    'ZEBRA crossing rule?',
  ];
  zebra.forEach((tx, k) =>
    mkQuiz(ctx, cls, day(10 + k), {
      title: 'zz' + k,
      students: ['ST001', 'ST002'],
      questions: [
        {
          id: 'q1',
          text: tx,
          type: 'single',
          options: [
            { id: 'o1', text: 'a' },
            { id: 'o2', text: 'b' },
          ],
          correct: ['o1'],
          points: 1,
        },
      ],
      answers: () => ['o1'],
    }),
  );
  r = (await A('/api/v1/b8/assess/exposure')).j;
  const ez = r.rows.find(x => /zebra/i.test(x.text));
  ok(
    ez && ez.quizzes === 4 && ez.students === 2,
    'B8-038 one wording in 4 quizzes seen by 2 students: ' + JSON.stringify(ez),
  );
  // B8-039 (quiz Q4: bands easy1 medium3 hard0)
  r = (
    await R(
      '/api/v1/b8/assess/blueprint-conformity' + q({ quizId: Q4.q.id, blueprint: 'easy:1,medium:3,hard:2' }),
    )
  ).j;
  ok(
    r.conformityPct === 66.7 &&
      r.rows.find(x => x.band === 'hard').actual === 0 &&
      r.rows.find(x => x.band === 'medium').actual === 5,
    'B8-039 Σmin(actual,plan)=1+3+0 of 6 = 66.7%: ' + JSON.stringify(r.rows),
  );
  ok(
    (await R('/api/v1/b8/assess/blueprint-conformity' + q({ quizId: Q4.q.id, blueprint: 'easy:x' }))).s ===
      400,
    'B8-039 bad blueprint refused',
  );
  // B8-040: same title in two sessions of the cohort
  const now = Date.now(),
    RA = ended(ctx, cls, now - 5 * DAY),
    RB = ended(ctx, cls, now - 2 * DAY);
  const f = (e, s, a) =>
    mkQuiz(ctx, cls, s, { title: 'Retake Q', students: [e], answers: (i, j) => (j < a ? ['o1'] : ['o2']) });
  const Rq = f('ST001', RA, 1);
  f('ST002', RA, 4);
  f('ST003', RA, 1);
  f('ST003', RB, 1);
  const rb4 = f('ST004', RB, 1);
  ctx.db.t('quiz_attempts').update(rb4.at[0].id, { submittedAt: now - 60000 });
  r = (await R('/api/v1/b8/assess/retake-eligibility' + q({ quizId: Rq.q.id }))).j;
  const rr = e => r.rows.find(x => x.name === nm(e));
  ok(
    rr('ST001').eligible &&
      rr('ST002').reason === 'already passed' &&
      rr('ST003').reason === 'no attempts left' &&
      rr('ST004').reason === 'cooldown not over',
    'B8-040 eligible / passed / no attempts left / cooldown: ' + JSON.stringify(r.rows.map(x => x.reason)),
  );
  // B8-041
  const stem = [
    'What is the capital of Kenya today',
    'What is the capital city of Kenya today',
    'Define a router in networking',
  ];
  mkQuiz(ctx, cls, day(20), {
    title: 'stems',
    students: ['ST001'],
    questions: stem.map((tx, k) => ({
      id: 'q' + k,
      text: tx,
      type: 'single',
      options: [
        { id: 'o1', text: 'a' },
        { id: 'o2', text: 'b' },
      ],
      correct: ['o1'],
      points: 1,
    })),
    answers: () => ['o1'],
  });
  r = (await A('/api/v1/b8/assess/stem-similarity')).j;
  const c1 = r.rows.filter(x => x.text === stem[0] || x.text === stem[1]);
  ok(
    c1.length === 2 && c1[0].cluster === c1[1].cluster && !r.rows.some(x => x.text === stem[2]),
    'B8-041 the two capital-of-Kenya wordings cluster, the router question does not',
  );
  // B8-042 contrasting groups: competent have 70/80/90, not-yet 30/40/65
  const ccls = mkClass(ctx, { title: 'B8 cut' });
  ccls.outcomes = ['Cabling'];
  const pctOf = [90, 80, 70, 60, 40, 30];
  const Q8 = mkQuiz(ctx, ccls, ended(ctx, ccls, Y + 40 * DAY), {
    title: 'cutq',
    students: [0, 1, 2, 3, 4, 5].map(EX),
    qs: 10,
    answers: (i, j) => (j < pctOf[i] / 10 ? ['o1'] : ['o2']),
  });
  pctOf.forEach((p, i) =>
    ctx.db.t('b7_competency').insert({
      classId: ccls.id,
      sessionId: Q8.s.id,
      userId: uid(EX(i)),
      outcome: 'Cabling',
      result: i < 3 ? 'competent' : 'not_yet',
      attempt: 1,
    }),
  );
  r = (await R('/api/v1/b8/assess/cut-score' + q({ quizId: Q8.q.id, passPct: 50 }))).j.result;
  ok(
    r.competent === 3 &&
      r.notYet === 3 &&
      r.recommendedPass === 70 &&
      r.errorsAtRecommended === 0 &&
      r.errorsAtCurrent === 1 &&
      r.agreementPct === 100,
    'B8-042 best cut is 70% (zero errors); the current 50% misclassifies 1: ' + JSON.stringify(r),
  );
}
