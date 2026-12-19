// Further targeted checks for analytics services that had only generic smoke coverage.
import { makeLive } from '../lib/seed.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { tr, st1, ids, U } = W;
  const co = 'C2026-ICT';
  const g = (tok, p) => call(tok, 'GET', p);
  const ended = ctx.db
    .t('sessions')
    .all()
    .filter(s => s.status === 'ended' && ctx.db.t('classes').get(s.classId).cohortId === co)
    .sort((a, b) => a.plannedStart - b.plannedStart);
  const students = ctx.portal.cohortMembers(co).map(e => U(e).id);
  const st = (s, u) =>
    ctx.db.t('attendance').find(a => a.sessionId === s.id && a.userId === u)?.officialStatus || null;
  const att = x => ['present', 'late', 'left_early'].includes(x),
    cnt = x => att(x) || x === 'absent';
  // B4-004 heat map covers every counted record and every ended class
  const hm = (await g(tr.token, `/api/v1/b4/learners/heatmap?cohortId=${co}`)).j.cells;
  const recs = ended.reduce(
    (a, s) =>
      a +
      ctx.db
        .t('attendance')
        .all()
        .filter(x => x.sessionId === s.id && cnt(x.officialStatus)).length,
    0,
  );
  ok(
    hm.reduce((a, c) => a + c.records, 0) === recs && hm.reduce((a, c) => a + c.classes, 0) === ended.length,
    `B4-004 heat-map cells cover ${recs} records and ${ended.length} classes`,
  );
  // B4-005 buckets cover ended classes with attendees
  const withAtt = ended.filter(s =>
    ctx.db
      .t('attendance')
      .all()
      .some(x => x.sessionId === s.id && att(x.officialStatus)),
  ).length;
  const sp = (await g(tr.token, `/api/v1/b4/learners/size-participation?cohortId=${co}`)).j;
  ok(sp.buckets.reduce((a, b) => a + b.classes, 0) === withAtt, `B4-005 buckets cover ${withAtt} classes`);
  // B4-007 momentum: independent EWMA (alpha 0.5, last 8)
  const u1 = U('ST001').id;
  const seq = ended
    .map(s => st(s, u1))
    .filter(cnt)
    .map(x => (att(x) ? 1 : 0));
  const last8 = seq.slice(-8);
  let l = last8[0];
  for (const v of last8.slice(1)) l = 0.5 * v + 0.5 * l;
  const mo = (await g(st1.token, `/api/v1/b4/learners/momentum?cohortId=${co}`)).j.students[0];
  ok(
    mo &&
      Math.abs(mo.recentPct - 100 * l) < 0.11 &&
      Math.abs(mo.overallPct - (100 * seq.reduce((a, b) => a + b, 0)) / seq.length) < 0.11,
    `B4-007 EWMA ${mo?.recentPct} vs independent ${(100 * l).toFixed(1)}`,
  );
  // B4-008 shared absence: make two students absent together in four classes while everyone else attends those classes
  const A = U('ST004').id,
    B = U('ST005').id;
  const four = ended.slice(0, 4);
  for (const s of four)
    for (const u of students)
      ctx.db
        .t('attendance')
        .all()
        .filter(x => x.sessionId === s.id && x.userId === u)
        .forEach(x =>
          ctx.db.t('attendance').update(x.id, {
            officialStatus: [A, B].includes(u) ? 'absent' : 'present',
            technicalStatus: [A, B].includes(u) ? 'absent' : 'present',
          }),
        );
  for (const s of ended.slice(4))
    for (const u of [A, B])
      ctx.db
        .t('attendance')
        .all()
        .filter(x => x.sessionId === s.id && x.userId === u)
        .forEach(x =>
          ctx.db.t('attendance').update(x.id, { officialStatus: 'present', technicalStatus: 'present' }),
        );
  const sa = (await g(tr.token, `/api/v1/b4/learners/shared-absence?cohortId=${co}&minLift=2`)).j;
  const grp = sa.groups.find(
    x => x.members.includes(ctx.kit.userName(A)) && x.members.includes(ctx.kit.userName(B)),
  );
  ok(
    grp &&
      grp.size === 2 &&
      grp.jointAbsences === 4 &&
      grp.meanLift === Math.round(100 * (ended.length / 4)) / 100,
    `B4-008 pair found with lift ${grp?.meanLift} (expected ${ended.length / 4})`,
  );
  // B4-009 silent attenders vs independent count (no interactions seeded)
  const last6 = ended.slice(-6);
  const inter = new Map();
  for (const s of last6) {
    for (const c of ctx.db
      .t('chat')
      .all()
      .filter(c => c.sessionId === s.id && c.role === 'student' && !c.deleted))
      inter.set(c.userId, 1);
    for (const p of ctx.db
      .t('poll_responses')
      .all()
      .filter(p => p.sessionId === s.id && p.userId))
      inter.set(p.userId, 1);
    for (const q of ctx.db
      .t('questions')
      .all()
      .filter(q => q.sessionId === s.id))
      inter.set(q.userId, 1);
  }
  let exp = 0;
  for (const u of students) {
    const n = last6.filter(s => att(st(s, u))).length;
    if (n >= 3 && !inter.get(u)) exp++;
  }
  const si = (await g(tr.token, `/api/v1/b4/learners/silent?cohortId=${co}&window=6`)).j.students;
  ok(
    si.length === exp && si.every(x => x.attended >= 3),
    `B4-009 silent attenders ${si.length} = independent ${exp}`,
  );
  // B4-014 pacing labels follow thresholds
  const pp = (await g(tr.token, `/api/v1/b4/learners/quiz-pacing?cohortId=${co}`)).j.students;
  ok(
    pp.every(x => x.profile === (x.meanRatio < 0.5 ? 'rushed' : x.meanRatio > 1.5 ? 'slow' : 'steady')),
    `B4-014 ${pp.length} pacing profiles consistent with thresholds`,
  );
  // B4-015 lateness trend label consistent with slope
  const lt = (await g(tr.token, `/api/v1/b4/learners/lateness-trend?cohortId=${co}`)).j.students;
  ok(
    lt.every(
      x => x.trend === (x.slope >= 0.5 ? 'getting later' : x.slope <= -0.5 ? 'getting earlier' : 'stable'),
    ),
    `B4-015 ${lt.length} trend labels consistent`,
  );
  // B4-017 first/last quiz % for ST001 vs independent
  const sids = new Set(ended.map(s => s.id));
  const mine = ctx.db
    .t('quiz_attempts')
    .all()
    .filter(a => a.userId === u1 && a.submittedAt && a.max > 0 && sids.has(a.sessionId))
    .sort((a, b) => a.submittedAt - b.submittedAt);
  const qt = (await g(st1.token, `/api/v1/b4/learners/quiz-trend?cohortId=${co}`)).j.students[0];
  if (mine.length >= 3)
    ok(
      qt &&
        Math.abs(qt.firstPct - (100 * mine[0].score) / mine[0].max) < 0.11 &&
        Math.abs(qt.lastPct - (100 * mine.at(-1).score) / mine.at(-1).max) < 0.11 &&
        qt.quizzes === mine.length,
      'B4-017 first/last quiz % match independent',
    );
  else ok(!qt, 'B4-017 fewer than 3 quizzes → no row');
  // B4-019 quality link pairs bounded
  const ql = (await g(tr.token, `/api/v1/b4/learners/quality-link?cohortId=${co}`)).j;
  ok(
    ql.n <= ended.length - 1 && ql.pairs.every(p => p.poorPct >= 0 && p.poorPct <= 100),
    `B4-019 ${ql.n} class pairs, shares within 0–100`,
  );
  // B4-026 breakout balance flags a single-member room and size spread
  const L = makeLive(ctx, ['ST001', 'ST002', 'ST003'], {});
  const bo = ctx.sstate(L.session.id, 'breakouts', { rooms: [] });
  bo.rooms = [
    { id: 'r1', name: 'Room 1', members: [U('ST001').id, U('ST002').id] },
    { id: 'r2', name: 'Room 2', members: [U('ST003').id] },
  ];
  const bb = (await g(W.tr.token, `/api/v1/sessions/${L.session.id}/b4/breakout-balance`)).j;
  ok(
    bb.rooms.find(r => r.room === 'Room 2').flags.includes('single member') && bb.sizeSpread === 1,
    'B4-026 single-member room flagged',
  );
  // B4-033 expected arrivals: absent roster students ranked by likelihood, bounded
  const ea = (await g(W.tr.token, `/api/v1/sessions/${L.session.id}/b4/expected-arrivals`)).j.students;
  ok(
    ea.every(
      (x, i) =>
        x.likelihoodPct >= 0 &&
        x.likelihoodPct <= 100 &&
        (i === 0 || ea[i - 1].likelihoodPct >= x.likelihoodPct),
    ),
    `B4-033 ${ea.length} students ranked`,
  );
  // B4-056 weak outcomes: tag q1 and find a student who got it wrong
  const q = ctx.db.t('quizzes').get(ids.quizzes[0]);
  ctx.db.t('kv').insert({ id: 'b3outcomes:' + q.sessionId, v: { [q.id + ':q1']: 'topic x' } });
  const att1 = ctx.db
    .t('quiz_attempts')
    .all()
    .filter(a => a.quizId === q.id && a.submittedAt);
  const wrong = att1.find(
    a =>
      []
        .concat(a.answers.q1 || [])
        .sort()
        .join() !== [].concat(q.questions[0].correct).sort().join(),
  );
  if (wrong) {
    const email = ctx.db.t('users').get(wrong.userId).externalId;
    const tok = (await t.login(email)).token;
    const wo = (await g(tok, '/api/v1/b4/support/weak-outcomes')).j.outcomes;
    ok(
      wo.some(o => o.outcome === 'topic x' && o.pct === 0),
      'B4-056 wrong answer shows as 0% weak outcome',
    );
  } else ok(true, 'B4-056 no wrong q1 answer in seed (skipped)');
}
