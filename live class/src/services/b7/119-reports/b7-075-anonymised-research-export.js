// B7-075: a research dataset with no names: a one-time pseudonym per student, ranges instead of exact numbers, and rows in groups smaller than k removed.
import crypto from 'node:crypto';
import { svc, csvRows, act, tbl, F } from '../../../lib/b7.js';
export default svc({
  id: 'anonymised-research-export',
  code: 'B7-075',
  group: 'reports7',
  order: 923,
  who: ['admin'],
  name: 'Anonymised research export: one-time pseudonyms, generalised values, small groups suppressed (k-anonymity)',
  summary:
    'One row per student: pseudonym (HMAC with a random salt used for this export only, so two exports cannot be joined), cohort, attendance band (10-point ranges) and quiz band (10-point ranges). A group of rows with the same cohort and bands smaller than k (default 5) is dropped entirely. The reply states how many rows were suppressed. Each export is ledgered with its k and counts.',
  actions: [
    act(
      'export',
      'Download dataset',
      'POST',
      '/api/v1/b7/reports/research-export',
      { type: 'download', file: 'research.csv' },
      { who: ['admin'], fields: [F.num('k', 'Minimum group size k', 5), F.cohort({ optional: true })] },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/reports/research-export', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { k: 'int:2..50?', cohortId: 'str:1..60?' });
      const k = b.k || 5;
      const salt = crypto.randomBytes(16);
      const rows = [];
      for (const c of ctx.portal.cohortIds().filter(c => !b.cohortId || c === b.cohortId)) {
        const m = ctx.kit.matrix({ cohortId: c });
        const ids = new Set(
          ctx.db
            .t('sessions')
            .where(s => ctx.kit.cls(s)?.cohortId === c)
            .map(s => s.id),
        );
        for (const u of ctx.kit
          .cohortUserIds(c)
          .filter(id => ctx.db.t('users').get(id)?.role === 'student')) {
          const rt = m.rate(u);
          const at = ctx.db
            .t('quiz_attempts')
            .where(a => a.userId === u && a.submittedAt && a.max > 0 && ids.has(a.sessionId));
          const q = at.length ? at.reduce((s, a) => s + (100 * a.score) / a.max, 0) / at.length : null;
          const band = v =>
            v === null
              ? 'none'
              : Math.min(90, Math.floor(v / 10) * 10) + '-' + (Math.min(90, Math.floor(v / 10) * 10) + 10);
          rows.push({
            pid: crypto.createHmac('sha256', salt).update(u).digest('hex').slice(0, 12),
            cohort: c,
            att: band(rt.pct),
            quiz: band(q),
          });
        }
      }
      const g = new Map();
      for (const x of rows) {
        const key = x.cohort + '|' + x.att + '|' + x.quiz;
        (g.get(key) || g.set(key, []).get(key)).push(x);
      }
      const kept = [...g.values()].filter(v => v.length >= k).flat();
      const out = csvRows([
        ['pseudonym', 'cohort', 'attendance_band', 'quiz_band'],
        ...kept.map(x => [x.pid, x.cohort, x.att, x.quiz]),
      ]);
      ctx.log.audit(r, 'b7.research.exported', {
        k,
        rows: kept.length,
        suppressed: rows.length - kept.length,
      });
      return {
        __raw: {
          status: 200,
          body: out,
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': 'attachment; filename="research.csv"',
            'x-rows-suppressed': String(rows.length - kept.length),
            'x-rows-kept': String(kept.length),
          },
        },
      };
    });
  },
});
