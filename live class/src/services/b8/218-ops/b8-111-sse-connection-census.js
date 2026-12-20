// B8-111: live event-stream connections per session and per person, and connections left open on sessions that have ended.
import { watched } from '../../../lib/b8.js';
export default watched({
  id: 'sse-connection-census',
  code: 'B8-111',
  group: 'ops8',
  order: 1713,
  alert: 'ops.sse_leak',
  path: '/api/v1/b8/ops/connections',
  who: ['admin'],
  need: { need: 'admin' },
  name: 'Event-stream census: who is connected, and what is leaking',
  summary:
    'Counts open event-stream connections per session and per person from the live connection table. Flags (1) a person with more than 3 connections to one session, (2) connections still open on sessions that ended more than 10 minutes ago. A leak means a client that never closed, and each costs a socket and a heartbeat timer. Totals are included.',
  cols: [
    { key: 'problem', label: 'Problem' },
    { key: 'who', label: 'Who' },
    { key: 'class', label: 'Class' },
    { key: 'count', label: 'Connections' },
  ],
  run(ctx) {
    const rows = [];
    let total = 0;
    const now = Date.now();
    for (const [sid, set] of ctx.rt.clients) {
      total += set.size;
      const s = ctx.db.t('sessions').get(sid);
      const per = new Map();
      for (const c of set) per.set(c.userId, (per.get(c.userId) || 0) + 1);
      for (const [u, n] of per)
        if (n > 3)
          rows.push({
            problem: 'many connections',
            who: ctx.kit.userName(u),
            class: s ? ctx.kit.cls(s)?.title : sid,
            count: n,
          });
      if (
        s &&
        ['ended', 'archived', 'cancelled'].includes(s.status) &&
        set.size &&
        now - (s.actualEnd || s.plannedEnd) > 600000
      )
        rows.push({
          problem: 'open after the class ended',
          who: set.size + ' connection(s)',
          class: ctx.kit.cls(s)?.title,
          count: set.size,
        });
    }
    return {
      rows,
      total,
      sessions: ctx.rt.clients.size,
      summary: `${total} connection(s) on ${ctx.rt.clients.size} session(s); ${rows.length} problem(s).`,
    };
  },
});
