// B4-110: this week's key figures against last week's, with the biggest movers highlighted.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'weekly-snapshot-diff',
  code: 'B4-110',
  group: 'reports2',
  order: 373,
  who: ['trainer', 'admin'],
  name: 'Weekly snapshot diff: classes, attendance, quiz, feedback, incidents vs last week',
  summary:
    'For the cohorts you can see: classes held, attendance %, mean quiz %, mean feedback clarity and incidents reported, for the current and previous ISO weeks (Nairobi), with the change and a marker for moves of 10%+ (or 10 points). Weeks with no data show n/a rather than zero.',
  actions: [
    get(
      'Compare weeks',
      '/api/v1/b4/reports/week-diff',
      tbl(
        'metrics',
        'metric|Metric',
        'thisWeek|This week',
        'lastWeek|Last week',
        'change|Change',
        'mover|Notable|bool',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const { stats, tz, DAY } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/reports/week-diff', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const wk = [tz.weekKey(Date.now()), tz.weekKey(Date.now() - 7 * DAY)];
      const vis = s => r.user.role === 'admin' || ctx.kit.mineOrAdmin(r, s);
      const out = wk.map(w => {
        const ss = ctx.kit
          .endedSessions()
          .filter(s => tz.weekKey(s.actualStart || s.plannedStart) === w && vis(s));
        const ids = new Set(ss.map(s => s.id));
        let a = 0,
          n = 0;
        for (const s of ss)
          for (const x of ctx.kit.attendanceOf(s.id)) {
            const st = ctx.kit.statusOf(x);
            if (ctx.kit.COUNTED.includes(st)) {
              n++;
              if (ctx.kit.ATTENDED.includes(st)) a++;
            }
          }
        const qz = ctx.db
            .t('quiz_attempts')
            .where(t => t.submittedAt && t.max > 0 && ids.has(t.sessionId))
            .map(t => (100 * t.score) / t.max),
          fb = ctx.db
            .t('feedback')
            .where(f => ids.has(f.sessionId))
            .map(f => f.clarity)
            .filter(Number.isFinite);
        return {
          classes: ss.length,
          att: stats.pct(a, n),
          quiz: qz.length ? stats.round(stats.mean(qz), 1) : null,
          fb: fb.length ? stats.round(stats.mean(fb), 2) : null,
          inc: ctx.db.t('incidents').count(i => ids.has(i.sessionId)),
        };
      });
      const row = (metric, k, pts) => {
        const t = out[0][k],
          l = out[1][k];
        const ch = t !== null && l !== null ? stats.round(t - l, 2) : null;
        return {
          metric,
          thisWeek: t ?? 'n/a',
          lastWeek: l ?? 'n/a',
          change: ch ?? 'n/a',
          mover: ch !== null && (pts ? Math.abs(ch) >= 10 : l ? Math.abs(ch / l) >= 0.1 : false),
        };
      };
      return {
        weeks: wk,
        metrics: [
          row('Classes held', 'classes', false),
          row('Attendance %', 'att', true),
          row('Mean quiz %', 'quiz', true),
          row('Mean feedback clarity (1–5)', 'fb', false),
          row('Incidents reported', 'inc', false),
        ],
      };
    });
  },
});
