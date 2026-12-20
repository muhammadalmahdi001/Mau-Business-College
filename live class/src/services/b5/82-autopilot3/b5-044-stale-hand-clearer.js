// B5-044: autonomous: raised hands of students who are no longer in the room, or have waited too long, are removed from the live queue.
import { autoUi } from '../../../core/kit.js';
const DEF = { maxAgeMin: 30 };
export default {
  id: 'stale-hand-clearer',
  order: 354,
  group: 'autopilot3',
  codes: { 'B5-044': ['B', 'Stale-hand clearer: queue entries for absent students or older than N minutes'] },
  ui: autoUi('stale-hand-clearer', {
    title: 'Stale-hand clearer',
    summary:
      'Every 30 seconds, for live classes: a hand is removed when its student is no longer an active member or it has been raised longer than the maximum. The updated queue is pushed to everyone in the room so the trainer’s list stays true.',
    def: DEF,
    labels: { maxAgeMin: 'Max age (min)' },
    rows: 'stale',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'name', label: 'Student' },
      { key: 'ageMin', label: 'Age (min)' },
      { key: 'why', label: 'Reason' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const now = Date.now(),
        out = [];
      for (const s of ctx.kit.sessionsWhere(s => s.status === 'live')) {
        const q = ctx.sstate(s.id, 'hands', { queue: [] });
        const act = new Set(ctx.kit.membersOf(s.id, m => m.state === 'active').map(m => m.userId));
        for (const h of q.queue) {
          const age = (now - h.ts) / 60000;
          const why = !act.has(h.userId) ? 'left the room' : age > c.maxAgeMin ? 'too old' : null;
          if (why)
            out.push({ s, q, h, title: ctx.kit.cls(s).title, name: h.name, ageMin: Math.round(age), why });
        }
      }
      return out;
    };
    ctx.kit.auto('stale-hand-clearer', DEF, {
      ranges: { maxAgeMin: '1..240' },
      title: 'Stale-hand clearer',
      every: [
        30000,
        c => {
          const l = find(c);
          const touched = new Set();
          for (const x of l) {
            x.q.queue = x.q.queue.filter(h => h !== x.h);
            touched.add(x.s.id + '|' + JSON.stringify(x.q.queue.map(h => h.userId)));
          }
          const done = new Set();
          for (const x of l)
            if (!done.has(x.s.id)) {
              done.add(x.s.id);
              ctx.rt.publish(x.s.id, 'hand.queue', {
                queue: ctx.sstate(x.s.id, 'hands', { queue: [] }).queue,
              });
            }
          if (l.length) ctx.save();
          return { cleared: l.length };
        },
      ],
      extra: (r, c) => ({
        stale: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, q, h, ...x }) => x),
      }),
    });
  },
};
