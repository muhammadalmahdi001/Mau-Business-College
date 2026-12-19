// B7-101: JavaScript errors in people’s browsers are sent to the server and grouped, so a broken screen is noticed before anyone complains.
import crypto from 'node:crypto';
import { svc, get, tbl, b7t, clip } from '../../../lib/b7.js';
export default svc({
  id: 'client-error-collector',
  code: 'B7-101',
  group: 'platform7',
  order: 983,
  who: ['student', 'trainer', 'admin'],
  st: 'B',
  liveGlobal: 'live/b7-101-error-reporter.js',
  name: 'Client error collector: browser JavaScript errors grouped by message and place',
  summary:
    'The page reports uncaught errors and unhandled promise rejections (message, file, line, first stack frame, page address without query). The server groups by a fingerprint of message and first frame, counts users and occurrences, keeps the 300 newest groups, limits each person to 20 reports a minute, and trims every text field. Nothing the user typed is collected.',
  actions: [
    get(
      'Errors',
      '/api/v1/b7/client/errors',
      tbl('rows', 'message|Message', 'where|Where', 'count|Times', 'users|People', 'lastSeen|Last seen|time'),
      { who: ['admin'], auto: true },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('client_errors');
    const rate = new Map();
    ctx.route('POST', '/api/v1/b7/client/errors', { need: 'any', status: 202 }, r => {
      const now = Date.now();
      const h = (rate.get(r.user.id) || []).filter(t => now - t < 60000);
      if (h.length >= 20) return { dropped: true };
      h.push(now);
      rate.set(r.user.id, h);
      const b = ctx.validate(r.body, {
        message: 'str:1..300',
        source: 'str:0..200?',
        line: 'int:0..10000000?',
        stack: 'str:0..1500?',
        page: 'str:0..200?',
      });
      const frame = (b.stack || '').split('\n').find(x => /\d+:\d+/.test(x)) || b.source + ':' + b.line;
      const fp = crypto
        .createHash('sha1')
        .update(b.message + '|' + frame)
        .digest('hex')
        .slice(0, 12);
      const page = String(b.page || '')
        .split('?')[0]
        .split('#')[0];
      const ex = T.find(x => x.fp === fp);
      if (ex)
        T.update(ex.id, {
          count: ex.count + 1,
          lastSeen: now,
          userIds: [...new Set([...ex.userIds, r.user.id])].slice(0, 200),
        });
      else {
        T.insert({
          fp,
          message: clip(b.message, 200),
          where: clip(frame.trim(), 160),
          page,
          count: 1,
          firstSeen: now,
          lastSeen: now,
          userIds: [r.user.id],
        });
        for (const x of T.all()
          .sort((a, c) => c.lastSeen - a.lastSeen)
          .slice(300))
          T.remove(x.id);
      }
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/b7/client/errors', { need: 'admin' }, () => ({
      rows: T.all()
        .sort((a, b) => b.lastSeen - a.lastSeen)
        .slice(0, 100)
        .map(x => ({
          message: x.message,
          where: x.where,
          count: x.count,
          users: x.userIds.length,
          lastSeen: x.lastSeen,
        })),
    }));
  },
});
