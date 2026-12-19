// B11-010: the active-speaker indicator is decided on the server from every participant's audio level (LC-103).
import { multi, sget } from '../../../lib/b11.js';
import { electSpeaker } from '../../../../frontend/js/shared/room.js';
export default multi({
  id: 'speaker-election',
  code: 'B11-010',
  group: 'room11',
  order: 4110,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-room-bridge.js',
  limit:
    'TEST IN BROWSER: with three real microphones the highlighted tile must follow the person talking without flicker, and go quiet after about two seconds of silence.',
  closes: {
    'LC-103': [
      'K',
      'Server-side election with smoothing, margin, hold time and silence timeout is built and tested; the levels come from AnalyserNodes on real microphones',
    ],
  },
  name: 'Active speaker election: smoothed levels, hold time and silence timeout',
  summary:
    'Each browser sends only a level number (0 to 1), never audio. The server smooths the levels, makes a challenger beat the current speaker by a margin for a minimum time, and announces a change to the room. Nobody is highlighted after about two seconds of silence.',
  actions: [
    sget(
      'Current speaker',
      '/api/v1/sessions/:sid/b11/speaker',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin', 'student'] },
    ),
  ],
  routes(ctx) {
    const rooms = new Map();
    const room = sid => {
      let x = rooms.get(sid);
      if (!x) rooms.set(sid, (x = { st: null, last: {} }));
      return x;
    };
    ctx.b11 = ctx.b11 || {};
    ctx.b11.activeSpeaker = sid => rooms.get(sid)?.st?.current || null;
    ctx.route('POST', '/api/v1/sessions/:sid/b11/speaker/level', { need: 'member' }, r => {
      const b = ctx.validate(r.body, { level: 'num:0..1' });
      const R = room(r.session.id),
        now = Date.now();
      if (!ctx.media.can(r.session.id, r.user.id, r.access.relation, 'mic'))
        R.last[r.user.id] = { v: 0, t: now };
      else R.last[r.user.id] = { v: b.level, t: now };
      const readings = {};
      for (const [u, x] of Object.entries(R.last)) {
        if (now - x.t > 3000) delete R.last[u];
        else readings[u] = x.v;
      }
      const out = electSpeaker(R.st, readings, now);
      R.st = out.state;
      if (out.changed) ctx.rt.publish(r.session.id, 'speaker.current', { userId: R.st.current });
      return { result: { current: R.st.current } };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/speaker', { need: 'member' }, r => {
      const R = rooms.get(r.session.id);
      return {
        result: {
          current: R?.st?.current || null,
          name: R?.st?.current ? ctx.kit.userName(R.st.current) : null,
          since: R?.st?.since || null,
        },
      };
    });
    ctx.bus.on('session.ended', ({ session }) => rooms.delete(session?.id));
  },
});
