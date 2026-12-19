// B7-036: each student’s average quiz result is mapped to Distinction, Credit, Pass or Refer using thresholds the college sets.
import { svc, get, act, tbl, kv, F, cohortStudentIds, round } from '../../../lib/b7.js';
const DEF = { distinction: 70, credit: 60, pass: 50 };
export const bandOf = (pct, t) =>
  pct === null
    ? 'no result'
    : pct >= t.distinction
      ? 'Distinction'
      : pct >= t.credit
        ? 'Credit'
        : pct >= t.pass
          ? 'Pass'
          : 'Refer';
export default svc({
  id: 'competency-bands',
  code: 'B7-036',
  group: 'learn7',
  order: 844,
  who: ['trainer', 'admin'],
  name: 'Competency bands: Distinction / Credit / Pass / Refer from average quiz results with college-set thresholds',
  summary:
    'Thresholds default to 70 / 60 / 50 and can be changed by an administrator (they must descend). For a cohort the report lists each student’s number of graded quizzes, average percentage and band, then counts per band. Students with no graded quiz show “no result”.',
  actions: [
    get(
      'Cohort bands',
      '/api/v1/b7/learn/bands',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Student' },
          { key: 'quizzes', label: 'Quizzes' },
          { key: 'avg', label: 'Average %' },
          { key: 'band', label: 'Band' },
        ],
        note: 'summary',
      },
      { auto: true, fields: [F.cohort({ optional: false })] },
    ),
    act('set', 'Set thresholds', 'PUT', '/api/v1/b7/learn/bands', kv('thresholds'), {
      who: ['admin'],
      fields: [
        F.num('distinction', 'Distinction from %', 70),
        F.num('credit', 'Credit from %', 60),
        F.num('pass', 'Pass from %', 50),
      ],
    }),
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('competency-bands', DEF);
    ctx.route('GET', '/api/v1/b7/learn/bands', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const cohortId = r.query.cohortId;
      if (!cohortId) throw new ctx.HttpError(400, 'cohortId_required');
      ctx.kit.needCohort(r, cohortId);
      const t = cfg.get();
      const ids = new Set(
        ctx.db
          .t('sessions')
          .where(s => ctx.db.t('classes').get(s.classId)?.cohortId === cohortId)
          .map(s => s.id),
      );
      const by = new Map();
      for (const a of ctx.db
        .t('quiz_attempts')
        .where(a => a.submittedAt && ids.has(a.sessionId) && a.max > 0)) {
        const q = ctx.db.t('quizzes').get(a.quizId);
        if (q?.kind === 'quick') continue;
        const x = by.get(a.userId) || { n: 0, sum: 0 };
        x.n++;
        x.sum += (100 * a.score) / a.max;
        by.set(a.userId, x);
      }
      const rows = cohortStudentIds(ctx, cohortId)
        .map(uid => {
          const x = by.get(uid);
          const raw = x ? x.sum / x.n : null;
          return {
            userId: uid,
            name: ctx.kit.userName(uid),
            quizzes: x?.n || 0,
            avg: raw === null ? null : round(raw, 1),
            band: bandOf(raw, t),
          };
        })
        .sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
      const c = {};
      for (const x of rows) c[x.band] = (c[x.band] || 0) + 1;
      return {
        thresholds: t,
        rows,
        counts: c,
        summary: Object.entries(c)
          .map(([k, v]) => `${k}: ${v}`)
          .join(' · '),
      };
    });
    ctx.route('PUT', '/api/v1/b7/learn/bands', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { distinction: 'num:1..100', credit: 'num:1..100', pass: 'num:1..100' });
      if (!(b.distinction > b.credit && b.credit > b.pass))
        throw new ctx.HttpError(400, 'thresholds_must_descend');
      const v = cfg.set(b);
      ctx.log.audit(r, 'b7.bands.changed', v);
      return { thresholds: v };
    });
  },
});
