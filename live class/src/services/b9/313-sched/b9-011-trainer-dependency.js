// B9-011: cohorts where one trainer teaches (almost) everything — a single point of failure.
import { rpt, cohortsOf, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'trainer-dependency',
  code: 'B9-011',
  group: 'sched9',
  order: 2011,
  path: '/api/v1/b9/sched/trainer-dependency',
  name: 'Trainer dependency: cohorts that rely on one person for nearly all classes',
  summary:
    'Per cohort the share of non-cancelled sessions run by the most frequent lead is computed. Above the threshold (default 90%) with at least 5 sessions, the cohort has no practical cover if that trainer is absent. Co-trainers listed on the class are counted as cover.',
  fields: [{ name: 'threshold', label: 'Share above (%)', type: 'number', default: 90, optional: true }],
  cols: [
    { key: 'cohortId', label: 'Cohort' },
    { key: 'lead', label: 'Main trainer' },
    { key: 'sharePct', label: 'Share (%)' },
    { key: 'sessions', label: 'Sessions' },
    { key: 'cover', label: 'Co-trainers listed' },
  ],
  run(ctx, r) {
    const th = clamp(r.query.threshold, 90, 50, 100);
    const rows = [];
    for (const cid of cohortsOf(ctx, r)) {
      const ss = ctx.db
        .t('sessions')
        .where(s => s.status !== 'cancelled' && ctx.kit.cls(s)?.cohortId === cid);
      if (ss.length < 5) continue;
      const m = new Map();
      const cover = new Set();
      for (const s of ss) {
        const l = ctx.kit.leadIdOf(s);
        m.set(l, (m.get(l) || 0) + 1);
        for (const x of ctx.kit.cls(s).coIds || []) cover.add(x);
      }
      const [top, n] = [...m].sort((a, b) => b[1] - a[1])[0];
      const share = (100 * n) / ss.length;
      if (share >= th)
        rows.push({
          cohortId: cid,
          lead: ctx.kit.userName(top),
          sharePct: round(share, 1),
          sessions: ss.length,
          cover: [...cover].filter(x => x !== top).length,
        });
    }
    return { rows, summary: `${rows.length} cohort(s) depend on one trainer.` };
  },
});
