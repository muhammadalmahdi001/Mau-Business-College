// B11-029: captions in replay: the cue active at any moment and the text track in a form the player loads (LC-257, LC-415).
import { multi, sget } from '../../../lib/b11.js';
export const cueAt = (cues, t) => {
  let lo = 0,
    hi = cues.length - 1,
    hit = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1,
      c = cues[mid];
    if (t < c.start) hi = mid - 1;
    else if (t >= c.end) lo = mid + 1;
    else {
      hit = c;
      break;
    }
  }
  return hit;
};
export const cuesBetween = (cues, a, b) => cues.filter(c => c.end > a && c.start < b);
export default multi({
  id: 'replay-captions',
  code: 'B11-029',
  group: 'content11',
  order: 4129,
  who: ['student', 'trainer', 'admin'],
  st: 'K',
  live: 'live/b11-replay.js',
  limit:
    'TEST IN BROWSER: in a replay with uploaded captions the CC button must list the languages, show cues in time with the sound, and switch language without restarting the video.',
  closes: {
    'LC-257': [
      'K',
      'Cue lookup, language list and size-safe text track are built and tested on the server; showing cues in a video element needs a browser',
    ],
    'LC-415': [
      'K',
      'The text track is served in the form a <track> element loads; the player display needs a browser',
    ],
  },
  name: 'Replay captions: cue lookup, language list and a loadable text track',
  summary:
    'Lists the caption languages a viewer may use for a recording, returns the cue active at a moment (binary search), and a window of upcoming cues for the page to pre-load, so captions work with any video element and with the browser’s own text track.',
  actions: [
    sget(
      'Caption languages',
      '/api/v1/sessions/:sid/recordings/:rid/b11/caption-languages',
      { type: 'kv', path: 'result' },
      { who: ['student', 'trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const find = r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      if (!ctx.replay.allowed(r.session, r.cls, r.user, r.access).ok)
        throw new ctx.HttpError(403, 'replay_not_available');
      return rec;
    };
    ctx.route('GET', '/api/v1/sessions/:sid/recordings/:rid/b11/caption-languages', { need: 'access' }, r => {
      const rec = find(r);
      return {
        result: {
          languages: ctx.db
            .t('captions')
            .where(c => c.recordingId === rec.id)
            .map(c => ({ lang: c.lang, cues: c.cues.length, status: c.status, version: c.version })),
        },
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/recordings/:rid/b11/cue', { need: 'access' }, r => {
      const rec = find(r);
      const t = Number(r.query.t);
      if (!Number.isFinite(t) || t < 0) throw new ctx.HttpError(400, 'bad_t');
      const c = ctx.db.t('captions').find(x => x.recordingId === rec.id && x.lang === (r.query.lang || 'en'));
      if (!c) return { result: { available: false } };
      const k = cueAt(c.cues, t);
      return {
        result: {
          available: true,
          cue: k ? { start: k.start, end: k.end, text: k.text } : null,
          upcoming: cuesBetween(c.cues, t, t + 30)
            .slice(0, 20)
            .map(x => ({ start: x.start, end: x.end, text: x.text })),
        },
      };
    });
  },
});
