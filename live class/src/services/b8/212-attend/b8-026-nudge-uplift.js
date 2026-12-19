// B8-026: did students who received an absence follow-up attend the next class of the series more often than absentees who did not?
import { rpt, wilson, round } from '../../../lib/b8.js';
export default rpt({
  id: 'nudge-uplift',
  code: 'B8-026',
  group: 'attend8',
  order: 1112,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/attend/nudge-uplift',
  name: 'Nudge uplift: attendance at the next class after an absence follow-up versus no follow-up',
  summary:
    'For every absence in an ended class that has a later class in the same series, the student counts as nudged when an absence follow-up notification for that class exists. Reports the return rate of each group with 95% Wilson intervals and their difference. Observational, not a controlled trial.',
  cols: [
    { key: 'group', label: 'Group' },
    { key: 'n', label: 'Absences' },
    { key: 'returned', label: 'Attended next' },
    { key: 'ratePct', label: 'Return %' },
    { key: 'ci', label: '95% interval' },
  ],
  run(ctx, r) {
    const N = ctx.db.t('notifications');
    const g = { nudged: { n: 0, k: 0 }, notNudged: { n: 0, k: 0 } };
    const by = new Map();
    for (const s of ctx.kit.endedSessions())
      (by.get(s.classId) || by.set(s.classId, []).get(s.classId)).push(s);
    for (const list of by.values())
      for (let i = 0; i + 1 < list.length; i++) {
        const s = list[i],
          nx = list[i + 1];
        for (const a of ctx.kit.attendanceOf(s.id)) {
          if (ctx.kit.statusOf(a) !== 'absent') continue;
          const na = ctx.kit.attendanceOf(nx.id).find(x => x.userId === a.userId);
          if (!na) continue;
          const nudged =
            N.count(n => n.userId === a.userId && n.sessionId === s.id && /absence|catch/i.test(n.type)) > 0;
          const k = nudged ? g.nudged : g.notNudged;
          k.n++;
          if (ctx.kit.ATTENDED.includes(ctx.kit.statusOf(na))) k.k++;
        }
      }
    const row = (name, x) => {
      const w = wilson(x.k, x.n);
      return {
        group: name,
        n: x.n,
        returned: x.k,
        ratePct: x.n ? round((100 * x.k) / x.n, 1) : null,
        ci: w ? `${round(100 * w.lo, 1)}–${round(100 * w.hi, 1)}` : '—',
      };
    };
    const rows = [row('Followed up', g.nudged), row('Not followed up', g.notNudged)];
    const d =
      g.nudged.n && g.notNudged.n
        ? round(100 * (g.nudged.k / g.nudged.n - g.notNudged.k / g.notNudged.n), 1)
        : null;
    return {
      rows,
      differencePts: d,
      summary:
        d === null
          ? 'Not enough data in both groups.'
          : `Followed-up students returned ${d} points ${d >= 0 ? 'more' : 'less'} often.`,
    };
  },
});
