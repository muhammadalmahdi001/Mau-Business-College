// B5-038: autonomous: a class that has run for several sessions but has nothing scheduled any more is reported to admins so the series is not dropped by accident.
import { autoUi } from '../../../core/kit.js';
const DEF = { minPast: 3, recentDays: 14 };
export default {
  id: 'series-run-out-watch',
  order: 348,
  group: 'autopilot3',
  codes: { 'B5-038': ['B', 'Series run-out watch: classes with history but no future sessions'] },
  ui: autoUi('series-run-out-watch', {
    title: 'Series run-out watch',
    summary:
      'Every 6 hours: a class with at least N ended sessions, the latest within the recent window, and no draft, scheduled or live session ahead is listed and the admins alerted once per class. Cancelled sessions do not count as future.',
    def: DEF,
    labels: { minPast: 'Ended sessions needed', recentDays: 'Last session within (days)' },
    rows: 'ranOut',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'cohortId', label: 'Cohort' },
      { key: 'past', label: 'Ended sessions' },
      { key: 'lastAt', label: 'Last session', fmt: 'time' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const now = Date.now(),
        out = [];
      const by = new Map();
      for (const s of ctx.db.t('sessions').all())
        (by.get(s.classId) || by.set(s.classId, []).get(s.classId)).push(s);
      for (const [cid, l] of by) {
        const k = ctx.db.t('classes').get(cid);
        if (!k) continue;
        const ended = l.filter(s => s.status === 'ended');
        if (ended.length < c.minPast) continue;
        if (l.some(s => ['draft', 'scheduled', 'live'].includes(s.status))) continue;
        const last = Math.max(...ended.map(s => s.actualEnd || s.plannedEnd));
        if (now - last > c.recentDays * 86400000) continue;
        out.push({ classId: cid, title: k.title, cohortId: k.cohortId, past: ended.length, lastAt: last });
      }
      return out;
    };
    ctx.kit.auto('series-run-out-watch', DEF, {
      ranges: { minPast: '1..200', recentDays: '1..365' },
      title: 'Series run-out watch',
      every: [
        6 * 3600000,
        c => {
          let n = 0;
          for (const x of find(c)) {
            const a = ctx.kit.alert({
              kind: 'series.ran_out',
              severity: 'info',
              key: 'b5series:' + x.classId,
              ttlMs: c.recentDays * 86400000,
              text: `“${x.title}” (${x.cohortId}) has ${x.past} ended sessions and nothing scheduled ahead.`,
            });
            if (!a.duplicate) n++;
          }
          return { alerted: n };
        },
      ],
      extra: (r, c) => ({
        ranOut:
          r.user.role === 'admin'
            ? find(c)
            : find(c).filter(x => ctx.db.t('classes').get(x.classId).leadId === r.user.id),
      }),
    });
  },
};
