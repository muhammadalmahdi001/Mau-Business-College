// Known-answer tests for B9-085..B9-092 (student self-service reports).
import { mkClass, mkSess, ended, mkAtt, mkQuiz } from '../lib/mk8.js';
import { isolate, past, rowOf, DAYMS } from '../lib/iso9.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  const S = p => call(st1.token, 'GET', p);
  const uid = e => ctx.identity.ensure(e).id;
  const me = uid('ST001');
  const R = ['o1'],
    X = ['o2'];
  // B9-085
  isolate(ctx);
  const c1 = mkClass(ctx, { title: 'Soon class', lead: 'TR001' });
  const s1 = mkSess(ctx, c1, Date.now() + 2 * DAYMS, Date.now() + 2 * DAYMS + 3600000);
  const c1b = mkClass(ctx, { title: 'Later class', lead: 'TR001' });
  mkSess(ctx, c1b, Date.now() + 20 * DAYMS, Date.now() + 20 * DAYMS + 3600000);
  ctx.db.t('materials').insert({ sessionId: s1.id, title: 'Slides', status: 'published', versions: [] });
  ctx.db.t('materials').insert({ sessionId: s1.id, title: 'Draft', status: 'draft', versions: [] });
  let r = (await S('/api/v1/b9/me/week-ahead')).j;
  const mine7 = r.rows.filter(x => /Soon|Later/.test(x.title));
  ok(
    mine7.length === 1 && mine7[0].title === 'Soon class' && mine7[0].materials === 1,
    'B9-085 only the class in the next 7 days with its 1 published file: ' + JSON.stringify(mine7),
  );
  ok(
    (await S('/api/v1/b9/me/week-ahead?days=30')).j.rows.filter(x => /Soon|Later/.test(x.title)).length === 2,
    'B9-085 30-day view shows both',
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b9/me/week-ahead?studentId=' + uid('ST002'))).s === 200 &&
      (await call(tr.token, 'GET', '/api/v1/b9/me/week-ahead')).s === 400,
    'B9-085 students ignore studentId; staff must give one',
  );
  // B9-086
  isolate(ctx);
  const u1 = mkClass(ctx, { title: 'UQ', unit: 'UQ' }),
    u2 = mkClass(ctx, { title: 'UR', unit: 'UR' });
  'PPPA'
    .split('')
    .forEach((c, i) => mkAtt(ctx, ended(ctx, u1, past(20 - i)), 'ST001', c === 'P' ? 'present' : 'absent'));
  'PAAA'
    .split('')
    .forEach((c, i) => mkAtt(ctx, ended(ctx, u2, past(10 - i)), 'ST001', c === 'P' ? 'present' : 'absent'));
  r = (await S('/api/v1/b9/me/attendance-by-unit')).j;
  ok(
    r.rows.length === 2 &&
      r.rows[0].unitId === 'UR' &&
      r.rows[0].pct === 25 &&
      r.rows[0].flag === 'below 75%' &&
      rowOf(r.rows, 'unitId', 'UQ').pct === 75 &&
      rowOf(r.rows, 'unitId', 'UQ').flag === '',
    'B9-086 UR 25% flagged first, UQ 75% fine: ' + JSON.stringify(r.rows),
  );
  // B9-087
  isolate(ctx);
  const c3 = mkClass(ctx, { title: 'Catch' });
  const a1 = ended(ctx, c3, past(6)),
    a2 = ended(ctx, c3, past(5)),
    a3 = ended(ctx, c3, past(4));
  mkAtt(ctx, a1, 'ST001', 'absent');
  mkAtt(ctx, a2, 'ST001', 'present');
  mkAtt(ctx, a3, 'ST001', 'excused');
  for (const s of [a1, a3])
    ctx.db.t('recordings').insert({ sessionId: s.id, state: 'complete', durationMs: 600000 });
  mkQuiz(ctx, c3, a2, { title: 'Missed quiz', students: ['ST002'], answers: () => R });
  r = (await S('/api/v1/b9/me/catch-up')).j;
  ok(
    r.rows.length === 2 &&
      r.rows.some(x => x.kind === 'watch' && x.note === '10 min recording') &&
      r.rows.some(x => x.kind === 'quiz' && x.title === 'Missed quiz'),
    'B9-087 absent class with recording and the unsubmitted quiz listed, excused class not: ' +
      JSON.stringify(r.rows),
  );
  // B9-088
  isolate(ctx);
  const c4 = mkClass(ctx, { title: 'Weak' });
  mkQuiz(ctx, c4, ended(ctx, c4, past(3)), {
    title: 'Weak quiz',
    students: ['ST001', 'ST002', 'ST003', 'ST004', 'ST005', 'ST006'],
    answers: (i, j) => (i === 0 && j === 0 ? X : R),
  });
  r = (await S('/api/v1/b9/me/weak-questions')).j;
  ok(
    r.rows.length === 1 && r.rows[0].mine === 'B' && r.rows[0].correct === 'A' && r.rows[0].classPct === 83.3,
    'B9-088 I chose B on question 1; 5 of 6 got it right: ' + JSON.stringify(r.rows),
  );
  // B9-089
  isolate(ctx);
  const c5 = mkClass(ctx, { title: 'Target' });
  'PPPA'
    .split('')
    .forEach((c, i) => mkAtt(ctx, ended(ctx, c5, past(30 - i)), 'ST001', c === 'P' ? 'present' : 'absent'));
  for (let i = 1; i <= 4; i++) mkSess(ctx, c5, Date.now() + i * DAYMS, Date.now() + i * DAYMS + 3600000);
  r = (await S('/api/v1/b9/me/reach-target?target=80')).j.result;
  ok(
    r.countedSoFar === 4 &&
      r.attendedSoFar === 3 &&
      r.remainingClasses === 4 &&
      r.mustAttend === 4 &&
      r.canStillMiss === 0 &&
      r.highestPossiblePct === 87.5 &&
      /attend at least 4 of the 4/.test(r.verdict),
    'B9-089 80%: need all 4 remaining: ' + JSON.stringify(r),
  );
  r = (await S('/api/v1/b9/me/reach-target?target=40')).j.result;
  ok(r.mustAttend === 1 && r.canStillMiss === 3, 'B9-089 40%: need 1, can miss 3');
  ok(
    /already safe/.test((await S('/api/v1/b9/me/reach-target?target=20')).j.result.verdict) &&
      /out of reach/.test((await S('/api/v1/b9/me/reach-target?target=95')).j.result.verdict),
    'B9-089 20% already safe, 95% out of reach',
  );
  // B9-090
  isolate(ctx);
  const c6 = mkClass(ctx, { title: 'Rate' });
  const f1 = ended(ctx, c6, past(2));
  ctx.db.t('feedback').insert({ sessionId: f1.id, userId: me, clarity: 5, pace: 4, tech: 3, comment: '' });
  [1, 2, 3, 4].forEach((v, i) =>
    ctx.db
      .t('feedback')
      .insert({ sessionId: f1.id, userId: uid('ST00' + (i + 2)), clarity: v, pace: 2, tech: 5, comment: '' }),
  );
  r = (await S('/api/v1/b9/me/feedback-vs-class')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].myClarity === 5 &&
      r.rows[0].classClarity === 2.5 &&
      r.rows[0].classPace === 2 &&
      r.rows[0].classTech === 5,
    'B9-090 my 5 against the others’ mean 2.5: ' + JSON.stringify(r.rows),
  );
  ctx.db.t('feedback').remove(ctx.db.t('feedback').find(x => x.userId === uid('ST005')).id);
  ok(
    (await S('/api/v1/b9/me/feedback-vs-class')).j.rows[0].classClarity === null,
    'B9-090 with fewer than 4 others the class mean is withheld',
  );
  // B9-091
  isolate(ctx);
  const N = (e, type, read) =>
    ctx.db
      .t('notifications')
      .insert({ userId: uid(e), type, title: 'T ' + type, body: 'b', read, createdAt: Date.now() });
  for (let i = 0; i < 3; i++) N('ST001', 'a.a', false);
  N('ST001', 'b.b', false);
  N('ST001', 'b.b', true);
  for (let i = 0; i < 5; i++) N('ST002', 'a.a', false);
  r = (await S('/api/v1/b9/me/notification-digest')).j;
  ok(
    r.rows.length === 2 &&
      rowOf(r.rows, 'type', 'a.a').count === 3 &&
      rowOf(r.rows, 'type', 'b.b').count === 1,
    'B9-091 only my own 3 + 1 unread: ' + JSON.stringify(r.rows),
  );
  ok(
    (await call(adm.token, 'GET', '/api/v1/b9/me/notification-digest')).j.rows.length === 0,
    'B9-091 admin sees only their own (none)',
  );
  // B9-092
  isolate(ctx);
  const c7 = mkClass(ctx, { title: 'Arrive' });
  [10, 0, 4].forEach((m, i) => {
    const s = ended(ctx, c7, past(9 - i));
    mkAtt(ctx, s, 'ST001', 'present', { first: s.plannedStart + m * 60000 });
  });
  r = (await S('/api/v1/b9/me/lateness-profile')).j;
  ok(
    r.medianOffsetMin === 4 && r.onTimePct === 66.7 && r.rows.length >= 1,
    'B9-092 offsets 10, 0, 4 min → median 4, 2 of 3 within the 5-min grace: ' +
      JSON.stringify([r.medianOffsetMin, r.onTimePct]),
  );
}
