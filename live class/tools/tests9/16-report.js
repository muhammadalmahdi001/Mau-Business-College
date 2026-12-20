// Known-answer tests for B9-057..B9-066 (reports and exports).
import crypto from 'node:crypto';
import { mkClass, ended, mkAtt, mkQuiz, mkSess } from '../lib/mk8.js';
import { isolate, past, rowOf } from '../lib/iso9.js';
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  isolate(ctx);
  const G = (p, tok = adm.token) => call(tok, 'GET', p);
  const uid = e => ctx.identity.ensure(e).id;
  const nm = e => ctx.kit.userName(uid(e));
  const R = ['o1'],
    X = ['o2'];
  const cls = mkClass(ctx, { cohort: 'C2026-BUS', title: 'B9 report', lead: 'TR001', unit: 'RPT-1' });
  const S = [30, 29, 28].map(d => ended(ctx, cls, past(d), 60));
  S.forEach(s => {
    mkAtt(ctx, s, 'ST016', 'present');
    mkAtt(ctx, s, 'ST017', 'absent');
  });
  mkAtt(ctx, S[0], 'ST018', 'late', { first: S[0].plannedStart + 12 * 60000 });
  mkAtt(ctx, S[1], 'ST018', 'late', { first: S[1].plannedStart + 3 * 60000 });
  const qz = mkQuiz(ctx, cls, S[0], {
    title: 'Report quiz',
    students: ['ST016', 'ST018', 'ST019', 'ST020'],
    answers: (i, j) => (j === 0 ? (i < 3 ? R : X) : j === 1 ? R : X),
  });
  // B9-057
  let r = await G('/api/v1/b9/reports/cohort-roll?cohortId=C2026-BUS');
  const row = rowOf(r.j.rows, 'student', nm('ST016'));
  ok(
    row.counted === 3 &&
      row.attendedPct === 100 &&
      row.quizMean === 50 &&
      rowOf(r.j.rows, 'student', nm('ST017')).attendedPct === 0,
    'B9-057 ST016 3 of 3 attended, quiz mean 50%: ' + JSON.stringify(row),
  );
  const cs = await G('/api/v1/b9/reports/cohort-roll.csv?cohortId=C2026-BUS');
  ok(
    cs.s === 200 &&
      cs.h.get('x-content-sha256') === sha(cs.j) &&
      cs.j.split('\n')[0] === 'student,counted,attended_pct,absent,late,quiz_mean_pct,last_attended' &&
      cs.j.includes(nm('ST016') + ',3,100,0,0,50,'),
    'B9-057 CSV header, row and hash header',
  );
  // B9-058
  r = await G('/api/v1/b9/reports/quiz-items?quizId=' + qz.q.id);
  ok(
    r.j.rows[0].correctPct === 75 &&
      r.j.rows[1].correctPct === 100 &&
      r.j.rows[2].correctPct === 0 &&
      r.j.rows[2].topWrong.startsWith('o2 (100%)'),
    'B9-058 question 1 right for 3 of 4, 2 for all, 3 for none (everyone chose o2): ' +
      JSON.stringify(r.j.rows.map(x => [x.correctPct, x.topWrong])),
  );
  const qc = await G('/api/v1/b9/reports/quiz-items.csv?quizId=' + qz.q.id);
  ok(qc.s === 200 && qc.j.split('\n').length === 5, 'B9-058 CSV has header + 4 question rows');
  // B9-059
  r = await G('/api/v1/b9/reports/absence-notices?cohortId=C2026-BUS');
  ok(r.j.result.notices === 1, 'B9-059 one student has 3+ unexcused absences');
  const nt = await G('/api/v1/b9/reports/absence-notices/file?cohortId=C2026-BUS');
  ok(
    nt.s === 200 &&
      nt.j.includes(nm('ST017')) &&
      nt.j.includes('3 unexcused absence(s)') &&
      (nt.j.match(/^  - \d{4}-\d\d-\d\d$/gm) || []).length === 3 &&
      !nt.j.includes(nm('ST016')) &&
      /# exported-by=ADM001/.test(nt.j) &&
      nt.h.get('x-content-sha256') === sha(nt.j.replace(/\n# exported-by=[^\n]*\n$/, '')),
    'B9-059 letter for ST017 lists three dates, nobody else, watermark trailer present',
  );
  // B9-060
  r = await G('/api/v1/b9/reports/answer-sheet/file?quizId=' + qz.q.id + '&studentId=' + uid('ST020'));
  ok(
    r.s === 200 &&
      (r.j.match(/✘/g) || []).length === 3 &&
      (r.j.match(/✔/g) || []).length === 1 &&
      r.j.includes('1 / 4'),
    'B9-060 ST020 shows 1 tick and 3 crosses',
  );
  const stu = await login('ST016');
  const own = await G('/api/v1/b9/reports/answer-sheet/file?quizId=' + qz.q.id, stu.token);
  ok(own.s === 200 && own.j.includes('2 / 4'), 'B9-060 student sees own sheet');
  ctx.db.t('quizzes').update(qz.q.id, { status: 'open' });
  ok(
    (await G('/api/v1/b9/reports/answer-sheet?quizId=' + qz.q.id, stu.token)).s === 403,
    'B9-060 student refused while quiz is open',
  );
  ctx.db.t('quizzes').update(qz.q.id, { status: 'closed' });
  async function login(e) {
    return t.login(e);
  }
  // B9-061
  r = await G('/api/v1/b9/reports/teaching-log?sinceDays=90');
  ok(
    r.j.total === 3 && r.j.rows[0].planned === 60 && r.j.rows[0].actual === 60 && r.j.rows[0].sub === 'no',
    'B9-061 three classes taught, 60 min each',
  );
  const tl = await G('/api/v1/b9/reports/teaching-log.csv?sinceDays=90', tr.token);
  ok(
    tl.s === 200 && tl.j.split('\n').filter(Boolean).length === 4,
    'B9-061 trainer downloads own log (header + 3)',
  );
  // B9-062
  const up = mkSess(ctx, cls, Date.now() + 2 * 86400000, Date.now() + 2 * 86400000 + 3600000);
  r = await G('/api/v1/b9/reports/bulletin/file?cohortId=C2026-BUS');
  ok(
    r.s === 200 &&
      r.j.includes('B9 report') &&
      r.j.includes('Coming classes') &&
      r.j.includes('Report quiz') &&
      /0 of 3 present|2 of 3 present|1 of 3 present/.test(r.j),
    'B9-062 bulletin lists the coming class',
  );
  // B9-063
  r = await G('/api/v1/b9/reports/quiz-matrix?cohortId=C2026-BUS');
  ok(
    rowOf(r.j.rows, 'student', nm('ST016')).mean === 50 &&
      rowOf(r.j.rows, 'student', nm('ST020')).mean === 25,
    'B9-063 means 50% and 25%',
  );
  const qm = await G('/api/v1/b9/reports/quiz-matrix.csv?cohortId=C2026-BUS');
  ok(
    qm.j.split('\n')[0] === 'student,Report quiz,mean_pct' && qm.j.includes(nm('ST016') + ',50,50'),
    'B9-063 CSV columns follow the quizzes',
  );
  // B9-064
  r = await G('/api/v1/b9/reports/paper-register/file?sessionId=' + S[0].id);
  const members = ctx.kit.rosterOf(S[0]).filter(u => ctx.kit.user(u)?.role === 'student').length;
  ok(
    r.s === 200 &&
      (r.j.match(/<td><\/td><td><\/td><td><\/td>/g) || []).length === members &&
      r.j.includes('Trainer signature'),
    'B9-064 one blank row per rostered student: ' + members,
  );
  ok((await G('/api/v1/b9/reports/paper-register?sessionId=nope')).s === 404, 'B9-064 unknown session 404');
  // B9-065
  r = await G('/api/v1/b9/reports/late-arrivals?sinceDays=90');
  ok(
    r.j.total === 1 && r.j.rows[0].lateMin === 12 && r.j.rows[0].student === nm('ST018'),
    'B9-065 12-minute lateness listed, 3-minute one under the 5-minute minimum is not',
  );
  ok(
    (await G('/api/v1/b9/reports/late-arrivals?sinceDays=90&minLate=0')).j.total === 2,
    'B9-065 minimum 0 lists both',
  );
  // B9-066
  r = await G('/api/v1/b9/reports/unit-attendance');
  const ua = rowOf(r.j.rows, 'unitId', 'RPT-1');
  ok(
    ua && ua.classes === 3 && ua.records === 8 && ua.attendedPct === 62.5,
    'B9-066 unit RPT-1: 5 of 8 counted records attended = 62.5%: ' + JSON.stringify(ua),
  );
}
