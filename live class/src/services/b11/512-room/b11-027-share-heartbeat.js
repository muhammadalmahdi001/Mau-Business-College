// B11-027: the sharing indicator stays true: a heartbeat every few seconds keeps the banner alive, and a share whose browser vanished is cleared for everyone (LC-151).
import { multi, sget } from '../../../lib/b11.js';
export const STALE_MS = 20000;
export default multi({
  id: 'share-heartbeat',
  code: 'B11-027',
  group: 'room11',
  order: 4127,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-share.js',
  limit:
    'TEST IN BROWSER: share a screen, then close the sharing tab or pull the network cable; within about 20 seconds the “sharing” banner must disappear for everyone.',
  closes: {
    'LC-151': [
      'K',
      'Heartbeat, 20-second expiry and the broadcast that clears the banner are built and tested; the banner drawing and the vanishing browser need a real class',
    ],
  },
  name: 'Sharing indicator kept honest with a heartbeat and automatic expiry',
  summary:
    'While someone shares, their browser pings the server every five seconds. When the pings stop (closed tab, dead network, crashed browser) the server ends the share after twenty seconds and tells everyone, so the “sharing” banner never lies.',
  actions: [
    sget(
      'Current share',
      '/api/v1/sessions/:sid/b11/share/state',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin', 'student'] },
    ),
  ],
  routes(ctx) {
    const beats = new Map();
    const sweep = () => {
      const now = Date.now();
      for (const [sid, b] of beats) {
        const s = ctx.db.t('sessions').get(sid) && ctx.sstate(sid, 'screenshare', { by: null, since: null });
        if (!s || !s.by) {
          beats.delete(sid);
          continue;
        }
        if (now - b.t > STALE_MS) {
          const who = s.by;
          s.by = null;
          s.since = null;
          ctx.save();
          beats.delete(sid);
          ctx.rt.publish(sid, 'screenshare.state', {
            by: null,
            active: false,
            stoppedBy: 'system',
            reason: 'sharer_unreachable',
          });
          ctx.db.t('b11_share_outcomes').insert({ sid, userId: who, outcome: 'expired', ts: now });
        }
      }
    };
    const t = setInterval(sweep, 5000);
    t.unref?.();
    ctx.timers.push(t);
    ctx.b11 = ctx.b11 || {};
    ctx.b11.shareSweep = sweep;
    ctx.b11.shareBeats = beats;
    ctx.route('POST', '/api/v1/sessions/:sid/b11/share/heartbeat', { need: 'member' }, r => {
      const s = ctx.sstate(r.session.id, 'screenshare', { by: null, since: null });
      if (s.by !== r.user.id) return { result: { sharing: false } };
      beats.set(r.session.id, { t: Date.now(), by: r.user.id });
      return { result: { sharing: true, staleAfterMs: STALE_MS } };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/share/state', { need: 'member' }, r => {
      const s = ctx.sstate(r.session.id, 'screenshare', { by: null, since: null });
      const b = beats.get(r.session.id);
      return {
        result: {
          active: !!s.by,
          by: s.by,
          name: s.by ? ctx.kit.userName(s.by) : null,
          since: s.since,
          lastBeatMs: b ? Date.now() - b.t : null,
        },
      };
    });
  },
});
