// B3-018: suggests a break to the trainer after a long uninterrupted live stretch (time since start or last resume).
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 90 };
export default {
  id: 'break-reminder',
  order: 116,
  group: 'autopilot',
  codes: {
    'B3-018': ['B', 'Break reminder: suggests a break after N continuous live minutes, with one-click pause'],
  },
  ui: {
    ...autoUi('break-reminder', {
      title: 'Break reminder',
      summary:
        'Measures continuous live time from the class start or last resume (from the state-machine history) and suggests a break to staff. Rule-based; never pauses by itself.',
      def: DEF,
      labels: { afterMin: 'Suggest break after (min live)' },
      rows: 'live',
      cols: [
        { key: 'title', label: 'Live class' },
        { key: 'streakMin', label: 'Continuous min' },
      ],
    }),
    live: 'live/b3-018-break.js',
    alsoInSession: true,
  },
  init(ctx) {
    const streakStart = s => {
      const h = ctx.db
        .t('sm_history')
        .where(x => x.sessionId === s.id && x.to === 'live')
        .sort((a, b) => b.ts - a.ts)[0];
      return h ? h.ts : s.actualStart;
    };
    const live = () => ctx.kit.sessionsWhere(x => x.status === 'live' && x.actualStart);
    ctx.kit.auto('break-reminder', DEF, {
      ranges: { afterMin: '20..480' },
      title: 'Break reminder',
      every: [
        30000,
        c => {
          let n = 0;
          for (const s of live()) {
            const t0 = streakStart(s),
              min = (Date.now() - t0) / 60000;
            if (min < c.afterMin) continue;
            const al = ctx.kit.alert({
              kind: 'break.suggested',
              key: 'break:' + s.id + ':' + t0,
              severity: 'info',
              sessionId: s.id,
              notify: false,
              ttlMs: 24 * 3600000,
              text: `Live for ${Math.round(min)} minutes without a break. Consider a short pause.`,
            });
            if (!al.duplicate) {
              ctx.rt.publish(s.id, 'break.suggested', { minutes: Math.round(min) }, { staffOnly: true });
              n++;
            }
          }
          return { suggested: n };
        },
      ],
      extra: r => ({
        live: live()
          .filter(s => ctx.kit.mineOrAdmin(r, s))
          .map(s => ({
            title: ctx.kit.cls(s).title,
            streakMin: Math.round((Date.now() - streakStart(s)) / 60000),
          })),
      }),
    });
  },
};
