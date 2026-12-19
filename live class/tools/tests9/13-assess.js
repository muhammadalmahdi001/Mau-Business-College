// Known-answer tests for B9-025..B9-038 (assessment).
import { mkClass, ended, mkAtt, mkQuiz } from '../lib/mk8.js';
import { isolate, past, rowOf } from '../lib/iso9.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  isolate(ctx);
  const A = p => call(adm.token, 'GET', p);
  const nm = e => ctx.kit.userName(ctx.identity.ensure(e).id);
  const EX = (i, base = 16) => 'ST0' + String(base + i).padStart(2, '0');
  const cls = mkClass(ctx, { cohort: 'C2026-BUS', title: 'B9 assess' });
  const wipe = () => {
    for (const n of ['quizzes', 'quiz_attempts']) for (const x of ctx.db.t(n).all()) ctx.db.t(n).remove(x.id);
  };
  let dayN = 80;
  const day = () => ended(ctx, cls, past(--dayN));
  const R = ['o1'],
    W_ = ['o2'],
    BL = [];
  // B9-025 guess-corrected: 4 questions, 3 options each
  const Q1 = mkQuiz(ctx, cls, day(), {
    title: 'guess',
    students: ['ST016', 'ST017', 'ST018'],
    answers: (i, j) => (i === 0 ? R : i === 1 ? (j < 2 ? R : W_) : j < 2 ? R : BL),
  });
  let r = (await A('/api/v1/b9/assess/guess-corrected?quizId=' + Q1.q.id)).j;
  ok(
    rowOf(r.rows, 'student', nm('ST016')).correctedPct === 100 &&
      rowOf(r.rows, 'student', nm('ST017')).rawPct === 50 &&
      rowOf(r.rows, 'student', nm('ST017')).correctedPct === 25 &&
      rowOf(r.rows, 'student', nm('ST017')).drop === 25 &&
      rowOf(r.rows, 'student', nm('ST018')).correctedPct === 50 &&
      rowOf(r.rows, 'student', nm('ST018')).blank === 2,
    'B9-025 2 right + 2 wrong → 25%, 2 right + 2 blank → 50%: ' + JSON.stringify(r.rows),
  );
  ok((await A('/api/v1/b9/assess/guess-corrected?quizId=zzz')).s >= 400, 'B9-025 unknown quiz refused');
  // B9-026 blanks
  const Q2 = mkQuiz(ctx, cls, day(), {
    title: 'blank',
    students: ['ST016', 'ST017', 'ST018', 'ST019'],
    answers: (i, j) => (([0, 3].includes(i) && j >= 2) || (i === 1 && j === 3) ? BL : R),
  });
  r = (await A('/api/v1/b9/assess/blanks?quizId=' + Q2.q.id)).j;
  ok(
    r.rows[2].blanks === 2 &&
      r.rows[2].blankPct === 50 &&
      r.rows[3].blanks === 3 &&
      r.rows[3].blankPct === 75 &&
      r.trailingRuns === 2,
    'B9-026 blanks per question 0,0,2,3 and two attempts end with 2+ blanks: ' +
      JSON.stringify([r.rows.map(x => x.blanks), r.trailingRuns]),
  );
  // B9-027 time/score outliers
  const Q3 = mkQuiz(ctx, cls, day(), {
    title: 'timing',
    students: Array.from({ length: 10 }, (_, i) => EX(i, 16)),
    answers: (i, j) => (i === 9 ? (j === 0 ? R : W_) : R),
    secs: i => (i === 9 ? 3000 : 600),
  });
  r = (await A('/api/v1/b9/assess/time-score?quizId=' + Q3.q.id)).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].student === nm(EX(9)) &&
      r.rows[0].minutes === 50 &&
      r.rows[0].z > 2.8 &&
      r.rows[0].pct === 25,
    'B9-027 the slow 50-minute 25% attempt is the only outlier: ' + JSON.stringify(r.rows),
  );
  // B9-028 mean ladder (separate class so earlier quizzes do not mix in)
  const cl2 = mkClass(ctx, { cohort: 'C2026-ICT', title: 'Ladder' });
  const L = (title, d, right) =>
    mkQuiz(ctx, cl2, ended(ctx, cl2, past(d)), {
      title,
      students: ['ST001', 'ST002', 'ST003', 'ST004', 'ST005'],
      answers: (i, j) => (j < right[i] ? R : W_),
    });
  L('Ladder 1', 50, [4, 4, 4, 4, 0]);
  L('Ladder 2', 40, [3, 3, 3, 3, 0]);
  L('Ladder 3', 30, [4, 4, 2, 2, 2]);
  r = (await A('/api/v1/b9/assess/mean-ladder?cohortId=C2026-ICT')).j;
  ok(
    r.rows.map(x => x.meanPct).join() === '80,60,70' &&
      r.rows.map(x => x.change).join() === ',-20,10' &&
      r.rows[1].flag === 'big drop' &&
      !r.rows[2].flag,
    'B9-028 means 80, 60, 70 with a −20 drop flagged: ' +
      JSON.stringify(r.rows.map(x => [x.title, x.meanPct, x.change, x.flag])),
  );
  // B9-029 missed quizzes (ICT class cl3)
  const cl3 = mkClass(ctx, { title: 'Missed' });
  const m1 = ended(ctx, cl3, past(20)),
    m2 = ended(ctx, cl3, past(19));
  for (const s of [m1, m2]) for (const e of ['ST010', 'ST011']) mkAtt(ctx, s, e, 'present');
  mkQuiz(ctx, cl3, m1, { title: 'Missed 1', students: ['ST011'], answers: () => R });
  mkQuiz(ctx, cl3, m2, { title: 'Missed 2', students: ['ST012'], answers: () => R });
  r = (await A('/api/v1/b9/assess/missed-quizzes?cohortId=C2026-ICT')).j;
  ok(
    r.rows.length === 1 && r.rows[0].student === nm('ST010') && r.rows[0].missed === 2 && r.rows[0].of === 2,
    'B9-029 ST010 attended both classes and submitted neither: ' + JSON.stringify(r.rows),
  );
  // B9-030 z-scores: two quizzes, five students each, percentages known
  const cl4 = mkClass(ctx, { cohort: 'C2026-BUS', title: 'Zed' });
  const Z = [
    [4, 3, 2, 1, 0],
    [0, 1, 2, 3, 4],
  ];
  Z.forEach((v, k) =>
    mkQuiz(ctx, cl4, ended(ctx, cl4, past(15 - k)), {
      title: 'Z' + k,
      students: ['ST027', 'ST028', 'ST029', 'ST030', 'ST026'],
      answers: (i, j) => (j < v[i] ? R : W_),
    }),
  );
  const z = (arr, i) => {
    const m = arr.reduce((a, b) => a + b) / arr.length,
      s = Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / (arr.length - 1));
    return (arr[i] - m) / s;
  };
  r = (await A('/api/v1/b9/assess/z-scores?cohortId=C2026-BUS')).j;
  const zr = rowOf(r.rows, 'student', nm('ST027'));
  ok(
    zr &&
      zr.quizzes === 2 &&
      Math.abs(zr.meanZ - (z(Z[0], 0) + z(Z[1], 0)) / 2) < 0.011 &&
      Math.abs(zr.bestZ - Math.round(z(Z[0], 0) * 100) / 100) < 0.011 &&
      Math.abs(zr.worstZ + zr.bestZ) < 0.011,
    'B9-030 z-scores equal independently coded values (best/worst ±' + zr?.bestZ + ')',
  );
  // B9-031 most-missed
  wipe();
  const cl5 = mkClass(ctx, { title: 'Pool' });
  const qs = () => [
    {
      id: 'q1',
      text: 'Shared hard question?',
      type: 'single',
      options: [
        { id: 'o1', text: 'A' },
        { id: 'o2', text: 'B' },
      ],
      correct: ['o1'],
      points: 1,
    },
    {
      id: 'q2',
      text: 'Easy one',
      type: 'single',
      options: [
        { id: 'o1', text: 'A' },
        { id: 'o2', text: 'B' },
      ],
      correct: ['o1'],
      points: 1,
    },
  ];
  const six = ['ST001', 'ST002', 'ST003', 'ST004', 'ST005', 'ST006'];
  for (const [k, hard] of [
    [0, [1, 1, 1, 0, 0, 0]],
    [1, [1, 1, 1, 0, 0, 0]],
  ])
    mkQuiz(ctx, cl5, ended(ctx, cl5, past(12 - k)), {
      title: 'Pool' + k,
      students: six,
      questions: qs(),
      answers: (i, j) => (j === 0 ? (hard[i] ? R : W_) : i === 0 && k === 0 ? W_ : R),
    });
  r = (await A('/api/v1/b9/assess/most-missed?cohortId=C2026-ICT&top=3')).j;
  ok(
    r.rows[0].text === 'Shared hard question?' &&
      r.rows[0].wrongPct === 50 &&
      r.rows[0].answers === 12 &&
      r.rows[0].quizzes === 2 &&
      rowOf(r.rows, 'text', 'Easy one').wrongPct === 8.3,
    'B9-031 pooled wrong rates 50% and 8.3% (1 of 12): ' + JSON.stringify(r.rows),
  );
  // B9-032 unit pass rates
  const u1 = mkClass(ctx, { title: 'U1', unit: 'UX-1' }),
    u2 = mkClass(ctx, { title: 'U2', unit: 'UX-2' });
  mkQuiz(ctx, u1, ended(ctx, u1, past(9)), {
    title: 'u1q',
    students: ['ST001', 'ST002', 'ST003', 'ST004'],
    answers: (i, j) => (j < [4, 4, 2, 1][i] ? R : W_),
  });
  mkQuiz(ctx, u2, ended(ctx, u2, past(8)), {
    title: 'u2q',
    students: ['ST001', 'ST002'],
    answers: (i, j) => (j < [0, 1][i] ? R : W_),
  });
  r = (await A('/api/v1/b9/assess/unit-pass-rates')).j;
  ok(
    rowOf(r.rows, 'unitId', 'UX-1')?.passPct === 75 &&
      rowOf(r.rows, 'unitId', 'UX-1').attempts === 4 &&
      rowOf(r.rows, 'unitId', 'UX-2')?.passPct === 0 &&
      r.rows[0].unitId === 'UX-2',
    'B9-032 pass at 50% inclusive: UX-1 75%, UX-2 0%, lowest first: ' + JSON.stringify(r.rows),
  );
  // B9-033 consistency
  wipe();
  const cl6 = mkClass(ctx, { cohort: 'C2026-BUS', title: 'Steady' });
  const sc = [
    [4, 4, 4],
    [0, 0, 0],
    [2, 2, 2],
  ];
  sc[0] = [4, 0, 2];
  [0, 1, 2].forEach(k =>
    mkQuiz(ctx, cl6, ended(ctx, cl6, past(7 - k)), {
      title: 'S' + k,
      students: ['ST021', 'ST022'],
      answers: (i, j) => (j < (i === 0 ? sc[0][k] : 3) ? R : W_),
    }),
  );
  r = (await A('/api/v1/b9/assess/consistency?cohortId=C2026-BUS')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].student === nm('ST021') &&
      r.rows[0].sd === 50 &&
      r.rows[0].range === '0–100',
    'B9-033 results 100, 0, 50 → SD 50; steady 75,75,75 not listed: ' + JSON.stringify(r.rows),
  );
  // B9-034 time tightness
  const cl7 = mkClass(ctx, { title: 'Timed' });
  const Qt = mkQuiz(ctx, cl7, ended(ctx, cl7, past(5)), {
    title: 'timed',
    students: ['ST001', 'ST002', 'ST003', 'ST004'],
    answers: () => R,
    secs: i => [590, 580, 595, 100][i],
  });
  ctx.db.t('quizzes').update(Qt.q.id, { timeLimitSec: 600 });
  r = (await A('/api/v1/b9/assess/time-tightness')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].nearLimitPct === 75 &&
      r.rows[0].limitMin === 10 &&
      r.rows[0].medianUsedPct === 98.3,
    'B9-034 3 of 4 used over 90% of 10 min; median 98.3%: ' + JSON.stringify(r.rows),
  );
  // B9-035 late submissions
  const cl8 = mkClass(ctx, { title: 'Late' });
  const Ql = mkQuiz(ctx, cl8, ended(ctx, cl8, past(4)), {
    title: 'late',
    students: ['ST001', 'ST002', 'ST003'],
    answers: () => R,
  });
  Ql.at.forEach((a, i) =>
    ctx.db.t('quiz_attempts').update(a.id, { deadline: a.submittedAt + [-20000, 5000, 60000][i] }),
  );
  r = (await A('/api/v1/b9/assess/late-submissions')).j;
  ok(
    r.rows.length === 2 &&
      rowOf(r.rows, 'student', nm('ST001')).kind === 'after deadline' &&
      rowOf(r.rows, 'student', nm('ST001')).secondsFromDeadline === 20 &&
      rowOf(r.rows, 'student', nm('ST002')).kind === 'last seconds',
    'B9-035 20 s late and 5 s before the deadline found, 60 s early not: ' + JSON.stringify(r.rows),
  );
  // B9-036 lint
  const bad = [
    {
      id: 'q1',
      text: 'Fine?',
      type: 'single',
      options: [
        { id: 'o1', text: 'A' },
        { id: 'o2', text: 'B' },
      ],
      correct: ['o1'],
      points: 1,
    },
    {
      id: 'q2',
      text: 'Ghost answer?',
      type: 'single',
      options: [
        { id: 'o1', text: 'A' },
        { id: 'o2', text: 'B' },
      ],
      correct: ['o9'],
      points: 1,
    },
    {
      id: 'q3',
      text: 'Twins?',
      type: 'single',
      options: [
        { id: 'o1', text: 'Same' },
        { id: 'o2', text: 'same ' },
      ],
      correct: ['o1'],
      points: 1,
    },
    {
      id: 'q4',
      text: 'Free?',
      type: 'single',
      options: [
        { id: 'o1', text: 'A' },
        { id: 'o2', text: 'B' },
      ],
      correct: ['o1'],
      points: 0,
    },
    {
      id: 'q5',
      text: 'Two right?',
      type: 'single',
      options: [
        { id: 'o1', text: 'A' },
        { id: 'o2', text: 'B' },
      ],
      correct: ['o1', 'o2'],
      points: 1,
    },
  ];
  const Qb = mkQuiz(ctx, cl8, ended(ctx, cl8, past(3)), {
    title: 'lint',
    students: [],
    questions: bad,
    answers: () => R,
  });
  r = (await A('/api/v1/b9/assess/lint?quizId=' + Qb.q.id)).j;
  ok(
    r.rows.map(x => x.position + ':' + x.problem).join('|') ===
      '2:correct answer is not among the options|3:duplicate option text|4:points must be above 0|5:single choice has several correct answers',
    'B9-036 four faulty questions named: ' + JSON.stringify(r.rows.map(x => x.position + ':' + x.problem)),
  );
  const Qg = mkQuiz(ctx, cl8, ended(ctx, cl8, past(2)), { title: 'lintok', students: [], answers: () => R });
  ok(
    (await A('/api/v1/b9/assess/lint?quizId=' + Qg.q.id)).j.rows.length === 0,
    'B9-036 a well-formed quiz has no findings',
  );
  // B9-037 ceiling / floor
  wipe();
  const cl9 = mkClass(ctx, { title: 'Ceiling' });
  mkQuiz(ctx, cl9, ended(ctx, cl9, past(2)), {
    title: 'easy',
    students: ['ST001', 'ST002', 'ST003', 'ST004', 'ST005'],
    answers: (i, j) => (i < 3 ? R : j === 0 ? R : W_),
  });
  mkQuiz(ctx, cl9, ended(ctx, cl9, past(1)), {
    title: 'mid',
    students: ['ST001', 'ST002', 'ST003', 'ST004', 'ST005'],
    answers: (i, j) => (j < 2 ? R : W_),
  });
  r = (await A('/api/v1/b9/assess/ceiling-floor')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].title === 'easy' &&
      r.rows[0].fullPct === 60 &&
      r.rows[0].verdict === 'too easy (ceiling)',
    'B9-037 only the quiz with 3 of 5 full marks flagged: ' + JSON.stringify(r.rows),
  );
  // B9-038 bottom quartile
  wipe();
  const cl10 = mkClass(ctx, { cohort: 'C2026-BUS', title: 'Quart' });
  const ex8 = Array.from({ length: 8 }, (_, i) => EX(i, 16));
  [0, 1].forEach(k =>
    mkQuiz(ctx, cl10, ended(ctx, cl10, past(6 - k)), {
      title: 'Qt' + k,
      students: ex8,
      answers: (i, j) => (j < [0, 1, 2, 2, 3, 3, 4, 4][k ? 7 - 7 + i : i] ? R : W_),
    }),
  );
  r = (await A('/api/v1/b9/assess/bottom-quartile?cohortId=C2026-BUS')).j;
  ok(
    rowOf(r.rows, 'student', nm(EX(0)))?.bottomTimes === 2 &&
      rowOf(r.rows, 'student', nm(EX(1)))?.bottomTimes === 2 &&
      !rowOf(r.rows, 'student', nm(EX(7))),
    'B9-038 the two lowest scorers are bottom quartile on both quizzes, the top one never: ' +
      JSON.stringify(r.rows.map(x => [x.student, x.bottomTimes])),
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b9/assess/blanks?quizId=' + Q2.q.id)).s === 403,
    'B9-026 student refused',
  );
}
