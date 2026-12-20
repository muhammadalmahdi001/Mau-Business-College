// B11-028: replay playback speed: allowed rates, remembered choice, and watch time counted in media time so 2x does not double the credit (LC-256).
import { multi, sget, prefs11, b11t } from '../../../lib/b11.js';
import { PLAYBACK_RATES, mediaSeconds } from '../../../../frontend/js/shared/room.js';
export default multi({
  id: 'replay-speed',
  code: 'B11-028',
  group: 'content11',
  order: 4128,
  who: ['student', 'trainer', 'admin'],
  st: 'K',
  live: 'live/b11-replay.js',
  limit:
    'TEST IN BROWSER: play a real recording at 0.5x to 2x; sound must stay natural (preservesPitch), the speed must be remembered next time, and watch time must match the media played.',
  closes: {
    'LC-256': [
      'K',
      'Allowed rates, remembered rate and media-time watch accounting are built and tested; changing playbackRate on a real video element needs a browser',
    ],
  },
  name: 'Replay playback speed with media-time watch accounting',
  summary:
    'Seven speeds from 0.5x to 2x, remembered per person. The player reports play, pause and seek events; the server counts only media actually played (a seek or a speed change never inflates the time), so the “watched” figure means the same at any speed.',
  actions: [
    sget(
      'My speed',
      '/api/v1/b11/replay/speed',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['student', 'trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const P = prefs11(ctx, 'replay-speed');
    const T = b11t(ctx);
    const roles = ['student', 'trainer', 'admin'];
    ctx.route('GET', '/api/v1/b11/replay/speed', { need: 'any', roles }, r => ({
      result: { rate: P.get(r.user.id, { rate: 1 }).rate, rates: PLAYBACK_RATES },
    }));
    ctx.route('PUT', '/api/v1/b11/replay/speed', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, { rate: 'num:0.25..4' });
      if (!PLAYBACK_RATES.includes(b.rate))
        throw new ctx.HttpError(400, 'rate_not_offered', { rates: PLAYBACK_RATES });
      return { result: P.set(r.user.id, { rate: b.rate }) };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/recordings/:rid/b11/progress', { need: 'access' }, r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      if (!ctx.replay.allowed(r.session, r.cls, r.user, r.access).ok)
        throw new ctx.HttpError(403, 'replay_not_available');
      const b = ctx.validate(r.body, { events: 'arr:1..200' });
      const ev = b.events
        .map(e => ({ t: Number(e.t), pos: Number(e.pos), rate: Number(e.rate) || 1, type: String(e.type) }))
        .filter(
          e =>
            Number.isFinite(e.t) &&
            Number.isFinite(e.pos) &&
            ['play', 'pause', 'seek', 'end', 'tick'].includes(e.type),
        );
      const add = mediaSeconds(ev);
      const rows = T('replay_watch');
      const cur = rows.find(x => x.rid === rec.id && x.userId === r.user.id);
      const last = ev[ev.length - 1];
      const rec2 = {
        rid: rec.id,
        sid: rec.sessionId,
        userId: r.user.id,
        watchedSec: Math.min((cur?.watchedSec || 0) + add, (rec.durationSec || 1e9) * 3),
        lastPos: last?.pos ?? cur?.lastPos ?? 0,
        ts: Date.now(),
      };
      if (cur) rows.update(cur.id, rec2);
      else rows.insert(rec2);
      return { result: { addedSec: add, watchedSec: rec2.watchedSec, resumeAt: rec2.lastPos } };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/recordings/:rid/b11/progress', { need: 'access' }, r => {
      const x = T('replay_watch').find(w => w.rid === r.params.rid && w.userId === r.user.id);
      return { result: { watchedSec: x?.watchedSec || 0, resumeAt: x?.lastPos || 0 } };
    });
  },
});
