// B8-120: the browser proves WebRTC works by connecting two peers to each other locally; only pass/fail and time are sent.
import { multi, sget, b8t, pct } from '../../../lib/b8.js';
const family = ua =>
  /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Other';
export default multi({
  id: 'webrtc-self-test',
  code: 'B8-120',
  group: 'browser8',
  order: 1808,
  who: ['student', 'trainer', 'admin'],
  liveGlobal: 'live/b8-120-webrtc-test.js',
  name: 'WebRTC self-test: can this browser make a peer connection at all?',
  summary:
    'Once a day per browser the page connects two RTCPeerConnections to each other inside the page and sends a message over a data channel, within 5 seconds. The result is sent as pass/fail and milliseconds only: no addresses, candidates or device names leave the browser. The server keeps the latest result per person with the browser family (from the User-Agent header, not stored in full) and shows admins the pass rate per browser family.',
  actions: [
    sget(
      'Pass rate by browser',
      '/api/v1/b8/browser/webrtc-summary',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'family', label: 'Browser' },
          { key: 'people', label: 'People' },
          { key: 'passPct', label: 'Pass %' },
          { key: 'medianMs', label: 'Median ms' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const R = b8t(ctx)('webrtc');
    ctx.route('POST', '/api/v1/b8/browser/webrtc-test', { need: 'any', status: 201 }, r => {
      const b = ctx.validate(r.body, { ok: 'bool', ms: 'int:0..60000' });
      const fam = family(String(r.headers['user-agent'] || ''));
      const x = R.find(y => y.userId === r.user.id && y.family === fam);
      if (x) R.update(x.id, { ok: b.ok, ms: b.ms, at: Date.now() });
      else R.insert({ userId: r.user.id, family: fam, ok: b.ok, ms: b.ms, at: Date.now() });
      return { family: fam };
    });
    ctx.route('GET', '/api/v1/b8/browser/webrtc-summary', { need: 'admin' }, () => {
      const m = new Map();
      for (const x of R.all()) (m.get(x.family) || m.set(x.family, []).get(x.family)).push(x);
      const rows = [...m]
        .map(([f, a]) => {
          const ms = a
            .filter(x => x.ok)
            .map(x => x.ms)
            .sort((p, q) => p - q);
          return {
            family: f,
            people: a.length,
            passPct: pct(a.filter(x => x.ok).length, a.length),
            medianMs: ms.length ? ms[Math.floor(ms.length / 2)] : null,
          };
        })
        .sort((a, b) => b.people - a.people);
      return {
        rows,
        summary: `${rows.length} browser family(ies); ${R.count(x => !x.ok)} failing person-browser(s).`,
      };
    });
  },
});
