// B9-129: browsers report how far audio and video are out of step; the server flags people beyond the broadcast tolerance (LC-247).
import { multi, sget, b9t, avg, median, round, STAFF } from '../../../lib/b9.js';
export default multi({
  id: 'av-sync-monitor',
  code: 'B9-129',
  group: 'cap9',
  order: 2129,
  who: ['student', 'trainer', 'admin'],
  st: 'P',
  limit:
    'Server rules and the browser module are tested in real Chromium with a playing recorded video. A live WebRTC call with real microphones and the sync drift of real networks is not tested.',
  live: 'live/b9-129-av-sync.js',
  closes: {
    'LC-247': [
      'P',
      'Audio-video offset samples from browsers are stored and judged against the ITU tolerance (audio no more than 45 ms ahead or 125 ms behind video); the measuring module has not been run in a browser',
    ],
  },
  name: 'Audio-video sync monitor: lip-sync drift reported by each browser',
  summary:
    'While a class is running the browser compares the playback time of the video frame on screen with the audio clock and sends the offset in milliseconds every 30 seconds (positive = audio late). The server keeps the last 100 samples per person and class and judges against the ITU-R BT.1359 comfort window: audio up to 45 ms early or 125 ms late is acceptable. Staff see who is outside it, the median offset and how often, to tell a person’s device from a class-wide problem.',
  actions: [
    sget(
      'Sync status',
      '/api/v1/b9/cap/av-sync',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Person' },
          { key: 'samples', label: 'Samples' },
          { key: 'medianMs', label: 'Median offset (ms)' },
          { key: 'outsidePct', label: 'Outside window (%)' },
          { key: 'verdict', label: 'Verdict' },
        ],
        note: 'summary',
      },
      { auto: true, who: STAFF },
    ),
  ],
  routes(ctx) {
    const T = () => b9t(ctx)('avsync');
    const judge = ms => (ms < -45 ? 'audio early' : ms > 125 ? 'audio late' : 'ok');
    ctx.route('POST', '/api/v1/sessions/:sid/b9/av-sync', { need: 'member', status: 201 }, r => {
      const b = ctx.validate(r.body, { offsetMs: 'int:-5000..5000', samples: 'int:1..1000' });
      const T_ = T();
      T_.insert({
        sessionId: r.session.id,
        userId: r.user.id,
        offsetMs: b.offsetMs,
        n: b.samples,
        verdict: judge(b.offsetMs),
      });
      const mine = T_.where(x => x.sessionId === r.session.id && x.userId === r.user.id).sort(
        (a, c) => a.createdAt - c.createdAt,
      );
      for (const old of mine.slice(0, Math.max(0, mine.length - 100))) T_.remove(old.id);
      return { verdict: judge(b.offsetMs) };
    });
    ctx.route('GET', '/api/v1/b9/cap/av-sync', { need: 'any', roles: STAFF }, r => {
      const sid =
        r.query.sessionId ||
        ctx.db
          .t('sessions')
          .where(s => s.status === 'live')
          .map(s => s.id)[0];
      const by = new Map();
      for (const x of T().where(x => !sid || x.sessionId === sid))
        (by.get(x.userId) || by.set(x.userId, []).get(x.userId)).push(x.offsetMs);
      const rows = [...by]
        .map(([u, a]) => {
          const out = a.filter(v => judge(v) !== 'ok').length;
          return {
            name: ctx.kit.userName(u),
            samples: a.length,
            medianMs: Math.round(median(a)),
            outsidePct: round((100 * out) / a.length, 1),
            verdict: judge(median(a)),
          };
        })
        .sort((a, b) => b.outsidePct - a.outsidePct);
      return {
        rows,
        summary: `${rows.filter(x => x.verdict !== 'ok').length} of ${rows.length} person(s) with median offset outside the window.`,
      };
    });
  },
});
