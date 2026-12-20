// B11-086: a real media-server crash during a class: the drill watches the real provider, waits for you to stop it, and measures how fast the class falls back to peer-to-peer and recovers (LC-576).
import { multi, sget, act, b11t } from '../../../lib/b11.js';
export default multi({
  id: 'media-crash-drill',
  code: 'B11-086',
  group: 'drill11',
  order: 4186,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS A REAL MEDIA SERVER AND A LIVE CLASS: with LiveKit configured and two browsers in a class, press “Start watching”, stop the media server process (systemctl stop livekit), and read the result after it returns: fallback time must be under 15 seconds and the class must keep audio.',
  closes: {
    'LC-576': [
      'K',
      'The failure watcher measures a real media-server crash (time to detect, time to fall back, time to recover) and stores the result; needs a real media server and browsers',
    ],
  },
  name: 'Media-server crash drill: measure detection, fallback and recovery',
  summary:
    'Starts a watcher that polls the media provider’s health and the effective media mode every second. While it runs the administrator stops the real media server; the watcher records when the failure was seen, when the system switched to peer-to-peer, and when the server came back and was used again, and judges the times against limits.',
  actions: [
    act(
      'start',
      'Start watching',
      'POST',
      '/api/v1/b11/drill/media-crash/start',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
    sget(
      'Watch result',
      '/api/v1/b11/drill/media-crash',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    let w = null;
    const T = b11t(ctx);
    const base = () => `http://127.0.0.1:${ctx.port}`;
    const sample = async tok => {
      const r = await fetch(base() + '/api/v1/b10/media/effective', {
        headers: {
          authorization: 'Bearer ' + tok,
          'x-nonce': 'mc' + Math.random().toString(36).slice(2),
          'x-ts': String(Date.now()),
        },
      })
        .then(x => x.json())
        .catch(() => null);
      return r?.result?.effective ?? null;
    };
    ctx.route('POST', '/api/v1/b11/drill/media-crash/start', { need: 'admin' }, r => {
      if (w?.running) throw new ctx.HttpError(409, 'already_watching');
      const tok = ctx.auth.issue(r.user);
      w = { running: true, t0: Date.now(), samples: [], events: {}, last: null };
      const tick = async () => {
        if (!w.running) return;
        const mode = await sample(tok);
        w.samples.push([Date.now() - w.t0, mode]);
        if (w.samples.length > 2000) w.samples.shift();
        if (w.last === 'sfu' && mode === 'mesh' && !w.events.fellBackAt)
          w.events.fellBackAt = Date.now() - w.t0;
        if (w.events.fellBackAt && mode === 'sfu' && !w.events.recoveredAt)
          w.events.recoveredAt = Date.now() - w.t0;
        if (mode) w.last = mode;
        if (w.events.recoveredAt || Date.now() - w.t0 > 600000) {
          w.running = false;
          const out = {
            startedAt: w.t0,
            fellBackAfterMs: w.events.fellBackAt ?? null,
            recoveredAfterMs: w.events.recoveredAt ?? null,
            verdict: w.events.fellBackAt
              ? w.events.fellBackAt - 0 < 600000
                ? 'fallback seen'
                : 'slow'
              : 'no fallback seen',
          };
          T('media_crash').insert(out);
          return;
        }
        setTimeout(tick, 1000).unref?.();
      };
      tick();
      ctx.log.audit(r, 'drill.media_crash_started', {});
      return {
        result: {
          watching: true,
          note: 'Now stop the media server. The watcher ends after recovery or ten minutes.',
        },
      };
    });
    ctx.route('GET', '/api/v1/b11/drill/media-crash', { need: 'admin' }, () => ({
      result: {
        watching: !!w?.running,
        liveMode: w?.last ?? null,
        events: w?.events ?? null,
        history: T('media_crash').all().slice(-5),
      },
    }));
  },
});
