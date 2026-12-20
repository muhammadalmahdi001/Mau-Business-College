// B5-075: feedback rows with ratings outside 1–5, non-integers, or more than one submission by the same student for the same class.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'feedback-validator',
  code: 'B5-075',
  group: 'quality2',
  order: 406,
  who: ['admin'],
  name: 'Feedback validator: out-of-range ratings and double submissions',
  summary:
    'Clarity, pace and tech must be whole numbers 1–5 and each student may rate a class once. Bad rows distort trainer averages, so they are listed with the field and value.',
  actions: [
    get(
      'Scan',
      '/api/v1/b5/quality/feedback',
      tbl('rows', 'title|Class', 'name|Student', 'problem|Problem'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/quality/feedback', { need: 'admin' }, r => {
      const rows = [];
      const seen = new Map();
      for (const f of ctx.db.t('feedback').all()) {
        const s = ctx.db.t('sessions').get(f.sessionId);
        const title = s ? ctx.kit.cls(s)?.title : '(removed class)';
        for (const k of ['clarity', 'pace', 'tech']) {
          const v = f[k];
          if (v === undefined || v === null) continue;
          if (!Number.isInteger(v) || v < 1 || v > 5)
            rows.push({ title, name: ctx.kit.userName(f.userId), problem: `${k} = ${JSON.stringify(v)}` });
        }
        const key = f.sessionId + '|' + f.userId;
        seen.set(key, (seen.get(key) || 0) + 1);
        if (seen.get(key) === 2)
          rows.push({
            title,
            name: ctx.kit.userName(f.userId),
            problem: 'rated the same class more than once',
          });
      }
      return { rows, count: rows.length };
    });
  },
});
