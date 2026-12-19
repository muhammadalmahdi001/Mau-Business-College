// B7-059: when several students speak at once for a sustained time the lead gets one suggestion to mute students.
import { svc, get, kv, b7t } from '../../../lib/b7.js';
export default svc({
  id: 'crosstalk-detector',
  code: 'B7-059',
  group: 'live7',
  order: 891,
  scope: 'session',
  who: ['staff'],
  st: 'B',
  name: 'Crosstalk detector: several students speaking at once for a sustained time',
  summary:
    'Uses the loudness numbers from B7-058. When at least N different students (default 3) are above the speaking line in the same 5-second window for two consecutive windows, the lead receives one alert per 5 minutes suggesting “mute all students”. Only counts are alerted; no audio is involved.',
  actions: [
    get(
      'Recent events',
      '/api/v1/sessions/:sid/b7/crosstalk',
      {
        type: 'table',
        rows: 'events',
        cols: [
          { key: 'at', label: 'When', fmt: 'time' },
          { key: 'speakers', label: 'Students speaking' },
        ],
      },
      { auto: true, who: ['staff'] },
    ),
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('crosstalk-detector', { minSpeakers: 3, windowSec: 5 });
    const E = new Map();
    const W = new Map();
    ctx.bus.on('b7.audio', ({ sid, now }) => {
      const c = cfg.get();
      const m = ctx.b7.audio.sess(sid);
      const speakers = [...m].filter(([uid, e]) =>
        !e.unmutedSince
          ? false
          : now - e.ts <= c.windowSec * 1000 &&
            e.level >= ctx.b7.audio.SPEAK &&
            ctx.db.t('users').get(uid)?.role === 'student',
      ).length;
      const w = W.get(sid) || { hits: 0 };
      w.hits = speakers >= c.minSpeakers ? w.hits + 1 : 0;
      W.set(sid, w);
      if (w.hits >= 2 * c.minSpeakers) {
        w.hits = 0;
        const a = ctx.kit.alert({
          kind: 'audio.crosstalk',
          severity: 'info',
          sessionId: sid,
          key: 'b7xt:' + sid,
          ttlMs: 300000,
          text: `${speakers} students are speaking at the same time. Consider muting students.`,
        });
        if (!a.duplicate) {
          const l = E.get(sid) || [];
          l.unshift({ at: now, speakers });
          E.set(sid, l.slice(0, 30));
        }
      }
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b7/crosstalk', { need: 'staff' }, r => ({
      config: cfg.get(),
      events: E.get(r.session.id) || [],
    }));
  },
});
