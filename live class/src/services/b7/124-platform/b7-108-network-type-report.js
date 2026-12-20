// B7-108: browsers say what kind of connection they are on (4G, 3G, data-saver); staff see how many students are on slow or metered links before choosing video quality.
import { svc, get, tbl, kv, F, b7t, pct } from '../../../lib/b7.js';
export default svc({
  id: 'network-type-report',
  code: 'B7-108',
  group: 'live7',
  order: 893,
  scope: 'session',
  who: ['staff'],
  st: 'B',
  live: 'live/b7-108-network-type.js',
  name: 'Network-type report: how many students are on slow or data-saver connections, with a video-quality suggestion',
  summary:
    'Each student’s browser posts effectiveType (slow-2g, 2g, 3g, 4g), the data-saver flag and the downlink estimate once when joining and when it changes. Staff see counts per type, the number on data-saver and a suggestion: when at least a quarter of students are on 3G or slower or on data-saver, start the class with audio and slides only and make video optional. Unknown (no report) is shown separately.',
  actions: [
    get(
      'Connection mix',
      '/api/v1/sessions/:sid/b7/network-type',
      { type: 'kv', path: 'summary' },
      { auto: true, who: ['staff'] },
    ),
  ],
  init(ctx) {
    const M = new Map();
    ctx.bus.on('session.state', ({ session, to }) => {
      if (['ended', 'cancelled', 'archived'].includes(to)) M.delete(session.id);
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b7/network-type', { need: 'member', status: 202 }, r => {
      const b = ctx.validate(r.body, {
        type: 'enum:slow-2g|2g|3g|4g',
        saveData: 'bool',
        downlink: 'num:0..10000?',
      });
      const m = M.get(r.session.id) || M.set(r.session.id, new Map()).get(r.session.id);
      m.set(r.user.id, { ...b, at: Date.now() });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b7/network-type', { need: 'staff' }, r => {
      const m = M.get(r.session.id) || new Map();
      const students = ctx.kit
        .membersOf(r.session.id, x => x.role === 'student' && x.state === 'active')
        .map(x => x.userId);
      const c = { 'slow-2g': 0, '2g': 0, '3g': 0, '4g': 0, unknown: 0 };
      let saver = 0;
      for (const u of students) {
        const e = m.get(u);
        if (!e) c.unknown++;
        else {
          c[e.type]++;
          if (e.saveData) saver++;
        }
      }
      const slow = c['slow-2g'] + c['2g'] + c['3g'] + saver;
      const known = students.length - c.unknown;
      const suggestion =
        known && slow / known >= 0.25
          ? 'A quarter or more are on slow or data-saver links: start with audio and slides, make video optional.'
          : 'Connections look adequate for video.';
      return { summary: { students: students.length, ...c, dataSaver: saver, suggestion } };
    });
  },
});
