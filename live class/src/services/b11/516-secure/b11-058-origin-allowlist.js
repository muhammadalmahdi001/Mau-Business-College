// B11-058: the list of web origins allowed to open the event stream and WebSocket from another site, editable by the administrator with strict validation (LC-386).
import { multi, sget, act, kvGet, kvSet } from '../../../lib/b11.js';
export function normalizeOrigin(s) {
  let u;
  try {
    u = new URL(String(s).trim());
  } catch {
    return { ok: false, why: 'not_a_url' };
  }
  if (!['https:', 'http:'].includes(u.protocol)) return { ok: false, why: 'scheme' };
  if (u.username || u.password) return { ok: false, why: 'credentials_in_url' };
  if (u.pathname !== '/' || u.search || u.hash) return { ok: false, why: 'must_be_origin_only' };
  if (u.hostname === '*' || /\*/.test(u.hostname)) return { ok: false, why: 'wildcards_not_allowed' };
  if (u.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(u.hostname))
    return { ok: false, why: 'http_only_for_localhost' };
  return { ok: true, origin: u.origin };
}
export default multi({
  id: 'origin-allowlist',
  code: 'B11-058',
  group: 'secure11',
  order: 4158,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-386': [
      'B',
      'Origins allowed to open the event stream and WebSocket from another site are an administrator-editable, strictly validated list (https only, no wildcards, no paths); the stream and WebSocket check it on every connection',
    ],
  },
  name: 'Allowed origins for the stream and WebSocket, editable and validated',
  summary:
    'The administrator keeps the list of sites (for example the college portal) that may embed the class. Each entry must be a bare https origin; wildcards, paths, credentials and plain http (except localhost) are refused. The stream and WebSocket check it on every connection, and each change is written to the ledger.',
  actions: [
    sget(
      'Allowed origins',
      '/api/v1/b11/origins',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'add',
      'Add an origin',
      'POST',
      '/api/v1/b11/origins',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [{ name: 'origin', label: 'Origin (https://portal.example.ac.ke)' }] },
    ),
  ],
  routes(ctx) {
    const KEY = 'b11:origins';
    const fromEnv = () => (ctx.cfg.allowedOrigins || []).slice();
    const list = () => [...new Set([...fromEnv(), ...kvGet(ctx, KEY, [])])];
    ctx.b11 = ctx.b11 || {};
    ctx.b11.originAllowed = o => list().includes(o);
    ctx.route('GET', '/api/v1/b11/origins', { need: 'admin' }, () => ({
      result: { fromSettings: fromEnv(), added: kvGet(ctx, KEY, []) },
    }));
    ctx.route('POST', '/api/v1/b11/origins', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { origin: 'str:8..200' });
      const n = normalizeOrigin(b.origin);
      if (!n.ok) throw new ctx.HttpError(400, 'origin_refused', { why: n.why });
      const cur = kvGet(ctx, KEY, []);
      if (cur.length >= 20) throw new ctx.HttpError(409, 'too_many_origins');
      if (!cur.includes(n.origin)) kvSet(ctx, KEY, [...cur, n.origin]);
      ctx.log.audit(r, 'origins.added', { origin: n.origin });
      return { result: { added: n.origin } };
    });
    ctx.route('DELETE', '/api/v1/b11/origins', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { origin: 'str:8..200' });
      const cur = kvGet(ctx, KEY, []);
      kvSet(
        ctx,
        KEY,
        cur.filter(x => x !== b.origin),
      );
      ctx.log.audit(r, 'origins.removed', { origin: b.origin });
      return { result: { removed: b.origin } };
    });
  },
});
