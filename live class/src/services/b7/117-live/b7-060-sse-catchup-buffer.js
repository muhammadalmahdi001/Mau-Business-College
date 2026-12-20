// B7-060: the last events of each live class are kept, so a browser whose connection dropped can ask for what it missed instead of reloading the page.
import { svc, get, kv } from '../../../lib/b7.js';
export default svc({
  id: 'sse-catchup-buffer',
  code: 'B7-060',
  closes: {
    'LC-116': ['P', 'Missed room events can be replayed after a reconnect'],
    'LC-424': ['P', 'Reconnect recovery without page reload; events with function filters are not replayed'],
  },
  group: 'live7',
  order: 892,
  scope: 'session',
  who: ['member'],
  st: 'B',
  live: 'live/b7-060-catchup.js',
  name: 'Event catch-up buffer: a reconnecting browser fetches the events it missed',
  summary:
    'Every event published to a class is also written into a ring of the last 300 events, each stamped with a time and a sequence number. GET …/b7/missed?since=<time> returns the events after that time that this person was allowed to see: events addressed to named people only if they are named, staff-only events only for staff, and events with custom filters are never replayed.',
  actions: [
    get('Buffer state', '/api/v1/sessions/:sid/b7/missed', kv(), {
      who: ['member'],
      fields: [{ name: 'since', label: 'Since (ms timestamp)', type: 'number', default: 0, optional: true }],
    }),
  ],
  init(ctx) {
    const R = new Map();
    const orig = ctx.rt.publish.bind(ctx.rt);
    let seq = 0;
    ctx.rt.publish = (sid, type, data, o = {}) => {
      const ts = Date.now();
      const ring = R.get(sid) || R.set(sid, []).get(sid);
      ring.push({
        n: ++seq,
        ts,
        type,
        data,
        to: o.to || null,
        staffOnly: !!o.staffOnly,
        filtered: typeof o.filter === 'function',
      });
      if (ring.length > 300) ring.shift();
      return orig(sid, type, data, o);
    };
    ctx.bus.on('session.state', ({ session, to }) => {
      if (['archived', 'cancelled'].includes(to)) R.delete(session.id);
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b7/missed', { need: 'member' }, r => {
      const since = +r.query.since || 0;
      const staff = ctx.rbac.isStaff(r);
      const ring = R.get(r.session.id) || [];
      const events = ring
        .filter(
          e =>
            e.ts > since &&
            !e.filtered &&
            (!e.staffOnly || staff) &&
            (!e.to || e.to.includes(r.user.id) || (staff && e.to.length === 0)),
        )
        .map(e => ({ n: e.n, ts: e.ts, type: e.type, data: e.data }));
      const oldest = ring[0]?.ts || null;
      return {
        now: Date.now(),
        complete: since === 0 || (oldest !== null && since >= oldest) || !ring.length,
        count: events.length,
        events,
      };
    });
  },
});
