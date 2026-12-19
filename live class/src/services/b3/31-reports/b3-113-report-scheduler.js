// B3-113: automatically builds each cohort's weekly attendance summary and notifies the cohort's trainers with the headline numbers; admins can run it on demand.
import { autoUi } from '../../../core/kit.js';
const DEF = { weekday: 1, hour: 7, notifyTrainers: true };
export default {
  id: 'report-scheduler',
  order: 171,
  group: 'reports',
  codes: { 'B3-113': ['B', 'Report scheduler: weekly per-cohort attendance summary sent to trainers'] },
  ui: autoUi('report-scheduler', {
    title: 'Weekly report schedule',
    summary:
      "Once per ISO week, at the chosen weekday (0 Sun … 6 Sat) and hour (Nairobi), sends each cohort's trainers a notification with that cohort's previous-week attendance rate and the number below 70%. Runs only once per cohort per week.",
    def: DEF,
    labels: { weekday: 'Weekday (0–6)', hour: 'Hour (0–23)', notifyTrainers: 'Notify trainers' },
    who: ['admin'],
    rows: 'sent',
    cols: [
      { key: 'week', label: 'Week' },
      { key: 'cohortId', label: 'Cohort' },
      { key: 'ratePct', label: 'Rate %' },
      { key: 'below', label: 'Below 70%' },
    ],
  }),
  init(ctx) {
    const sent = () => ctx.db.t('kv').get('b3weekly')?.v || [];
    const save = v =>
      ctx.db.t('kv').get('b3weekly')
        ? ctx.db.t('kv').update('b3weekly', { v })
        : ctx.db.t('kv').insert({ id: 'b3weekly', v });
    const run = (c, force) => {
      const now = Date.now(),
        p = ctx.kit.tz.parts(now);
      if (!force && (p.wd !== c.weekday || p.hh < c.hour))
        return { sent: 0, skipped: 'not the scheduled time' };
      const wk = ctx.kit.tz.weekKey(now - 7 * 86400000);
      const from = now - 14 * 86400000,
        to = now - 0;
      const done = sent();
      let n = 0;
      for (const cohortId of new Set(
        ctx.db
          .t('classes')
          .all()
          .map(x => x.cohortId),
      )) {
        if (done.some(d => d.week === wk && d.cohortId === cohortId)) continue;
        const sessions = ctx.kit
          .endedSessions({ cohortId })
          .filter(s => ctx.kit.tz.weekKey(s.actualStart || s.plannedStart) === wk);
        if (!sessions.length) continue;
        const M = ctx.kit.matrix({ cohortId });
        const sub = M.students.map(u => M.rate(u, sessions)).filter(x => x.counted);
        if (!sub.length) continue;
        const rate = ctx.kit.stats.round(ctx.kit.stats.mean(sub.map(x => x.pct)), 1),
          below = sub.filter(x => x.pct < 70).length;
        const staff = [
          ...new Set(
            ctx.kit.sessionsWhere((x, cl) => cl.cohortId === cohortId).flatMap(x => ctx.kit.staffIdsOf(x)),
          ),
        ];
        if (c.notifyTrainers)
          ctx.notify(staff, {
            type: 'report.weekly',
            title: `Weekly attendance: ${cohortId}`,
            body: `${wk}: ${rate}% average over ${sessions.length} class(es); ${below} student(s) below 70%.`,
            dedupeKey: `wk:${cohortId}:${wk}`,
          });
        done.push({ week: wk, cohortId, ratePct: rate, below, at: now });
        n++;
      }
      save(done.slice(-200));
      return { sent: n, week: wk };
    };
    ctx.kit.auto('report-scheduler', DEF, {
      ranges: { weekday: '0..6', hour: '0..23' },
      title: 'Weekly report scheduler',
      every: [1800000, c => run(c, false)],
      extra: () => ({ sent: sent().slice(-30).reverse() }),
    });
  },
};
