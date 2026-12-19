// B5-037: autonomous: a live class running past its planned end while the same lead has another class starting soon raises an alert before the clash happens.
import { autoUi } from '../../../core/kit.js';
const DEF = { graceMin: 5, lookaheadMin: 20 };
export default {
  id: 'overrun-clash-alert',
  order: 347,
  group: 'autopilot3',
  codes: {
    'B5-037': [
      'B',
      'Overrun clash alert: running over while the next class of the same lead is about to start',
    ],
  },
  ui: autoUi('overrun-clash-alert', {
    title: 'Overrun clash alert',
    summary:
      'Every minute: a live class is past its planned end plus grace and the same lead has another class (not cancelled, not ended) due to start within the look-ahead. The lead and admins get one alert per pair.',
    def: DEF,
    labels: { graceMin: 'Grace after planned end (min)', lookaheadMin: 'Next class starts within (min)' },
    rows: 'clashes',
    cols: [
      { key: 'running', label: 'Running over' },
      { key: 'next', label: 'Next class' },
      { key: 'overMin', label: 'Over by (min)' },
      { key: 'startsInMin', label: 'Next starts in (min)' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const now = Date.now(),
        out = [];
      const live = ctx.kit.sessionsWhere(s => s.status === 'live' && now > s.plannedEnd + c.graceMin * 60000);
      for (const s of live) {
        const lead = ctx.kit.leadIdOf(s);
        const nxt = ctx.kit
          .sessionsWhere(
            n =>
              n.id !== s.id &&
              ['scheduled', 'draft'].includes(n.status) &&
              ctx.kit.leadIdOf(n) === lead &&
              n.plannedStart > s.plannedStart &&
              n.plannedStart <= now + c.lookaheadMin * 60000,
          )
          .sort((a, b) => a.plannedStart - b.plannedStart)[0];
        if (nxt)
          out.push({
            s,
            nxt,
            running: ctx.kit.cls(s).title,
            next: ctx.kit.cls(nxt).title,
            overMin: Math.round((now - s.plannedEnd) / 60000),
            startsInMin: Math.round((nxt.plannedStart - now) / 60000),
          });
      }
      return out;
    };
    ctx.kit.auto('overrun-clash-alert', DEF, {
      ranges: { graceMin: '0..60', lookaheadMin: '1..240' },
      title: 'Overrun clash alert',
      every: [
        60000,
        c => {
          let n = 0;
          for (const x of find(c)) {
            const a = ctx.kit.alert({
              kind: 'overrun.clash',
              severity: 'warn',
              sessionId: x.s.id,
              key: `b5clash:${x.s.id}:${x.nxt.id}`,
              ttlMs: 6 * 3600000,
              alsoAdmins: true,
              text: `“${x.running}” is ${x.overMin} min over while “${x.next}” starts in ${x.startsInMin} min with the same lead.`,
            });
            if (!a.duplicate) n++;
          }
          return { alerted: n };
        },
      ],
      extra: (r, c) => ({
        clashes: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, nxt, ...x }) => x),
      }),
    });
  },
};
