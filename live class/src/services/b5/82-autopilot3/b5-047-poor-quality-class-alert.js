// B5-047: autonomous: after a class ends, if a large share of its students spent most of their time on a poor connection, admins get one alert with the share.
import { autoUi } from '../../../core/kit.js';
const DEF = { withinHours: 12, minStudents: 5, sharePct: 40 };
export default {
  id: 'poor-quality-class-alert',
  order: 357,
  group: 'autopilot3',
  codes: { 'B5-047': ['B', 'Poor-quality class alert: most of the room on a poor connection'] },
  ui: autoUi('poor-quality-class-alert', {
    title: 'Poor-quality class alert',
    summary:
      'A student counts as “poor” in a class when at least half of their quality samples were tier poor. When the poor share of sampled students reaches the threshold (and enough students were sampled) the admins are alerted once — this points to a platform or server problem rather than individual home connections.',
    def: DEF,
    labels: {
      withinHours: 'Ended within (h)',
      minStudents: 'Min sampled students',
      sharePct: 'Alert at poor share %',
    },
    rows: 'flagged',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'sampled', label: 'Students sampled' },
      { key: 'poor', label: 'Mostly poor' },
      { key: 'pct', label: 'Share %' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const now = Date.now(),
        out = [];
      for (const s of ctx.kit.endedSessions({})) {
        if (!s.actualEnd || now - s.actualEnd > c.withinHours * 3600000) continue;
        const by = new Map();
        for (const q of ctx.db.t('quality').where(q => q.sessionId === s.id)) {
          const x = by.get(q.userId) || { n: 0, p: 0 };
          x.n++;
          if (q.tier === 'poor') x.p++;
          by.set(q.userId, x);
        }
        if (by.size < c.minStudents) continue;
        const poor = [...by.values()].filter(x => x.p / x.n >= 0.5).length;
        const pct = Math.round((1000 * poor) / by.size) / 10;
        if (pct >= c.sharePct) out.push({ s, title: ctx.kit.cls(s).title, sampled: by.size, poor, pct });
      }
      return out;
    };
    ctx.kit.auto('poor-quality-class-alert', DEF, {
      ranges: { withinHours: '1..168', minStudents: '2..500', sharePct: '5..100' },
      title: 'Poor-quality class alert',
      every: [
        600000,
        c => {
          let n = 0;
          for (const x of find(c)) {
            const a = ctx.kit.alert({
              kind: 'quality.class_poor',
              severity: 'warn',
              key: 'b5pq:' + x.s.id,
              ttlMs: 7 * 86400000,
              text: `${x.poor} of ${x.sampled} sampled students (${x.pct}%) were mostly on a poor connection in “${x.title}”.`,
            });
            if (!a.duplicate) n++;
          }
          return { alerted: n };
        },
      ],
      extra: (r, c) => ({
        flagged: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, ...x }) => x),
      }),
    });
  },
};
