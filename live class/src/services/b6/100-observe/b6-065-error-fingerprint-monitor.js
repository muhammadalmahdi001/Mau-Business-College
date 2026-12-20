// B6-065: server errors are grouped by a fingerprint (message + first stack frame) with first/last seen and counts, so one bug shows as one row; a new fingerprint alerts the administrators.
import { svc, get, tbl, sha } from '../../../lib/b6.js';
export default svc({
  id: 'error-fingerprint-monitor',
  code: 'B6-065',
  group: 'observe6',
  order: 711,
  who: ['admin'],
  name: 'Error fingerprint monitor: grouped server errors with first and last seen',
  closes: { 'LC-550': ['B', 'Errors grouped and counted; new error types alert administrators'] },
  summary:
    'Wraps the server’s error logger. Each error’s message (numbers removed) and first stack line form a fingerprint; counts persist in the store. The first time a fingerprint appears, administrators get a warning.',
  actions: [
    get(
      'Error groups',
      '/api/v1/b6/observe/errors',
      tbl(
        'rows',
        'message|Message',
        'where|Where',
        'count|Count',
        'first|First seen|time',
        'last|Last seen|time',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const E = () => ctx.db.t('b6_errors');
    const orig = ctx.log.error.bind(ctx.log);
    ctx.log.error = (msg, meta = {}) => {
      try {
        const m = String(meta.msg || meta.error || msg)
          .replace(/\d+/g, 'N')
          .slice(0, 160);
        const st =
          String(meta.stack || '')
            .split('\n')[1]
            ?.trim()
            .replace(/:\d+:\d+\)?$/, '') || '';
        const fp = sha(m + '|' + st).slice(0, 12);
        const x = E().get(fp);
        if (x) E().update(fp, { count: x.count + 1, last: Date.now() });
        else {
          E().insert({ id: fp, message: m, where: st, count: 1, first: Date.now(), last: Date.now() });
          ctx.kit.alert({
            kind: 'error.new_fingerprint',
            severity: 'warning',
            text: 'New server error: ' + m,
            audience: 'admins',
            key: 'b6:err:' + fp,
            ttlMs: 864e5,
          });
        }
      } catch {}
      return orig(msg, meta);
    };
    ctx.route('GET', '/api/v1/b6/observe/errors', { need: 'admin' }, () => ({
      rows: E()
        .all()
        .sort((a, b) => b.last - a.last)
        .slice(0, 100),
    }));
  },
});
