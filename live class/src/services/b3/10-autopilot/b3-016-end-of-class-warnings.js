// B3-016: broadcasts "class ends in 10 / 5 / 1 minutes" to everyone in the room (only the most urgent threshold crossed is sent).
import { autoUi } from '../../../core/kit.js';
const DEF = { t1: 10, t2: 5, t3: 1 };
export default {
  id: 'end-of-class-warnings',
  order: 114,
  group: 'autopilot',
  codes: {
    'B3-016': ['B', 'End-of-class countdown warnings broadcast to the room at 10/5/1 minutes (configurable)'],
  },
  ui: {
    ...autoUi('end-of-class-warnings', {
      title: 'End-of-class warnings',
      summary:
        'Publishes a "class.ending" event at each configured threshold before the planned end; the classroom shows a countdown banner. Each threshold fires once per session.',
      def: DEF,
      labels: { t1: 'First warning (min)', t2: 'Second (min)', t3: 'Final (min)' },
      rows: 'live',
      cols: [
        { key: 'title', label: 'Live class' },
        { key: 'remainingMin', label: 'Minutes left' },
        { key: 'sent', label: 'Warnings sent', fmt: 'json' },
      ],
    }),
    scope: 'session',
    who: ['any'],
    live: 'live/b3-016-end-warning.js',
    actions: [
      ...autoUi('end-of-class-warnings', { def: DEF }).actions.map(a => ({ ...a, who: a.who || ['staff'] })),
      {
        id: 'now',
        label: 'Time remaining',
        method: 'GET',
        path: '/api/v1/sessions/:sid/ending',
        fields: [],
        auto: true,
        render: {
          type: 'kv',
          keys: ['endsAt', 'remainingMs', 'sent'],
          fmt: { endsAt: 'time', remainingMs: 'dur', sent: 'json' },
        },
      },
    ],
  },
  init(ctx) {
    const st = sid => ctx.sstate(sid, 'b3-endwarn', { sent: [] });
    ctx.route('GET', '/api/v1/sessions/:sid/ending', { need: 'member' }, r => ({
      endsAt: r.session.plannedEnd,
      remainingMs: r.session.plannedEnd - Date.now(),
      sent: st(r.session.id).sent,
    }));
    ctx.kit.auto('end-of-class-warnings', DEF, {
      ranges: { t1: '1..120', t2: '1..120', t3: '1..120' },
      title: 'End-of-class warnings',
      every: [
        10000,
        c => {
          const ths = [c.t1, c.t2, c.t3].sort((a, b) => b - a);
          let n = 0;
          for (const s of ctx.kit.sessionsWhere(x => x.status === 'live')) {
            const rem = s.plannedEnd - Date.now();
            if (rem <= 0) continue;
            const state = st(s.id);
            const crossed = ths.filter(t => rem <= t * 60000 && !state.sent.includes(t));
            if (!crossed.length) continue;
            const t = Math.min(...crossed);
            state.sent.push(...crossed);
            ctx.save();
            ctx.rt.publish(s.id, 'class.ending', { minutes: t, endsAt: s.plannedEnd });
            n++;
          }
          return { broadcasts: n };
        },
      ],
      extra: () => ({
        live: ctx.kit
          .sessionsWhere(x => x.status === 'live')
          .map(s => ({
            title: ctx.kit.cls(s).title,
            remainingMin: Math.round((s.plannedEnd - Date.now()) / 60000),
            sent: st(s.id).sent,
          })),
      }),
    });
  },
};
