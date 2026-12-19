// B4-024: warns the lead when no student has interacted for N minutes in a live class.
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 12, minLiveMin: 15 };
export default {
  id: 'dead-air-detector',
  order: 234,
  group: 'live',
  codes: {
    'B4-024': ['B', 'Dead-air detector: no student interaction for N minutes → nudge to ask something'],
  },
  ui: autoUi('dead-air-detector', {
    title: 'Dead-air detector',
    summary:
      'Last student interaction = latest of chat message, poll answer, question or reaction/hand signal. If a live class has run at least the minimum minutes and the silence exceeds the threshold, staff get one alert (repeats only after 20 minutes).',
    def: DEF,
    labels: { afterMin: 'Silence threshold (min)', minLiveMin: 'Only after live for (min)' },
    rows: 'live',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'silentMin', label: 'Minutes since student interaction' },
    ],
  }),
  init(ctx) {
    const T = n => ctx.db.t(n);
    const last = s => {
      const sid = s.id;
      let t = 0;
      for (const c of T('chat').where(c => c.sessionId === sid && c.role === 'student' && !c.deleted))
        t = Math.max(t, c.ts);
      for (const p of T('poll_responses').where(p => p.sessionId === sid))
        t = Math.max(t, p.submittedAt || 0);
      for (const q of T('questions').where(q => q.sessionId === sid)) t = Math.max(t, q.createdAt || 0);
      for (const x of ctx.b3?.activity?.state(sid).signals || []) t = Math.max(t, x.ts);
      return t || s.actualStart || s.plannedStart;
    };
    const live = () => ctx.kit.sessionsWhere(s => s.status === 'live');
    const calc = (s, c) => {
      const m = Math.round((Date.now() - last(s)) / 60000);
      const liveMin = Math.round((Date.now() - (s.actualStart || s.plannedStart)) / 60000);
      return { m, ok: liveMin >= c.minLiveMin && m >= c.afterMin };
    };
    ctx.kit.auto('dead-air-detector', DEF, {
      ranges: { afterMin: '3..120', minLiveMin: '5..240' },
      title: 'Dead-air detector',
      every: [
        30000,
        c => {
          let alerts = 0;
          for (const s of live()) {
            const x = calc(s, c);
            if (!x.ok || !ctx.seats.occupied(s.id)) continue;
            const a = ctx.kit.alert({
              kind: 'dead_air',
              key: 'dead_air:' + s.id,
              ttlMs: 20 * 60000,
              severity: 'info',
              sessionId: s.id,
              text: `No student interaction for ${x.m} minutes in ${ctx.kit.cls(s).title}. Try a quick poll or a direct question.`,
            });
            if (!a.duplicate) alerts++;
          }
          return { alerts };
        },
      ],
      extra: r => ({
        live: live()
          .filter(s => ctx.kit.mineOrAdmin(r, s))
          .map(s => ({ title: ctx.kit.cls(s).title, silentMin: Math.round((Date.now() - last(s)) / 60000) })),
      }),
    });
  },
};
