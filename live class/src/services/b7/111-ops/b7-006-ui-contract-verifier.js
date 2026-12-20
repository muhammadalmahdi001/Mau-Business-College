// B7-006: calls every read-only action the console offers, as an administrator, and checks that the reply has the fields the screen is told to draw.
import { svc, act, tbl, kv, b7t, selfCall } from '../../../lib/b7.js';
const dig = (o, p) =>
  !p
    ? o
    : String(p)
        .split('.')
        .reduce((x, k) => (x == null ? x : x[k]), o);
export const checkRender = (spec = {}, body) => {
  const t = spec.type || 'json';
  const bad = [];
  if (t === 'table' || t === 'bars' || t === 'timeline') {
    const rows = dig(body, spec.rows);
    if (!Array.isArray(rows)) bad.push(`rows path “${spec.rows}” is not a list`);
    else if (rows.length) {
      const keys =
        t === 'table'
          ? (spec.cols || []).map(c => c.key)
          : t === 'bars'
            ? [spec.label, spec.value]
            : [spec.time, spec.label];
      for (const k of keys.filter(Boolean))
        if (dig(rows[0], k) === undefined) bad.push(`column “${k}” missing in first row`);
    }
  } else if (t === 'kv') {
    const o = dig(body, spec.path);
    if (spec.path && (o === undefined || o === null || typeof o !== 'object'))
      bad.push(`path “${spec.path}” is not an object`);
  } else if (t === 'list') {
    if (!Array.isArray(dig(body, spec.path))) bad.push(`path “${spec.path}” is not a list`);
  } else if (t === 'text') {
    if (dig(body, spec.path) === undefined) bad.push(`path “${spec.path}” missing`);
  }
  return bad;
};
export default svc({
  id: 'ui-contract-verifier',
  code: 'B7-006',
  group: 'ops7',
  order: 805,
  who: ['admin'],
  name: 'UI contract verifier: every console action’s reply checked against the fields its screen draws',
  summary:
    'For each GET action in the feature catalogue the server calls its own route as an administrator (a sample class stands in for :sid), then checks that the result list/object/columns named by the screen exist in the reply. Actions with required inputs, downloads and other drills are skipped and counted.',
  actions: [
    act(
      'run',
      'Run the contract check',
      'POST',
      '/api/v1/b7/ui-contract/run',
      {
        type: 'table',
        rows: 'failures',
        cols: [
          { key: 'code', label: 'Feature' },
          { key: 'action', label: 'Action' },
          { key: 'problem', label: 'Problem' },
        ],
        note: 'summary',
      },
      {
        who: ['admin'],
        fields: [{ name: 'limit', label: 'Max actions', type: 'number', default: 400, optional: true }],
      },
    ),
    act('last', 'Last result', 'GET', '/api/v1/b7/ui-contract/last', kv(), { auto: true }),
  ],
  init(ctx) {
    const KV = () => ctx.db.t('kv');
    const K = 'b7:ui-contract';
    ctx.route('POST', '/api/v1/b7/ui-contract/run', { need: 'admin' }, async r => {
      const lim = Math.max(1, Math.min(2000, +r.body?.limit || 400));
      const admin = ctx.db.t('users').find(u => u.role === 'admin' && u.active);
      const tok = ctx.auth.issue(admin);
      const sess = ctx.db
        .t('sessions')
        .all()
        .sort((a, b) => (b.actualEnd || 0) - (a.actualEnd || 0))[0];
      const cls = ctx.db.t('classes').all()[0];
      let checked = 0,
        ok = 0,
        skipped = 0;
      const failures = [],
        skips = {};
      const skip = why => {
        skipped++;
        skips[why] = (skips[why] || 0) + 1;
      };
      const t0 = Date.now();
      for (const m of ctx.services) {
        if (!m.ui?.actions || Date.now() - t0 > 90000) continue;
        const code = Object.keys(m.codes)[0];
        for (const a of m.ui.actions) {
          if (checked >= lim) break;
          if (a.method !== 'GET') continue;
          if (a.render?.type === 'download') {
            skip('download');
            continue;
          }
          if (/\/b7\/(ui-contract|drill)/.test(a.path)) {
            skip('drill');
            continue;
          }
          if (
            (a.fields || []).some(
              f => !f.optional && f.default === undefined && f.type !== 'checkbox' && f.name !== 'sid',
            )
          ) {
            skip('required_input');
            continue;
          }
          let p = a.path;
          if (p.includes(':sid')) {
            if (!sess) {
              skip('no_session');
              continue;
            }
            p = p.replace(':sid', sess.id);
          }
          if (p.includes(':cid')) {
            if (!cls) {
              skip('no_class');
              continue;
            }
            p = p.replace(':cid', cls.id);
          }
          if (/:[a-zA-Z]+/.test(p)) {
            skip('path_param');
            continue;
          }
          const q = (a.fields || [])
            .filter(f => f.default !== undefined && f.name !== 'sid' && !p.includes(':' + f.name))
            .map(f => encodeURIComponent(f.name) + '=' + encodeURIComponent(f.default));
          if (q.length) p += (p.includes('?') ? '&' : '?') + q.join('&');
          checked++;
          const res = await selfCall(ctx, tok, 'GET', p);
          if (res.status >= 500) {
            failures.push({ code, action: a.id, path: p, problem: 'server error ' + res.status });
            continue;
          }
          if (res.status >= 400) {
            skip('refused_' + res.status);
            checked--;
            continue;
          }
          const bad = checkRender(a.render, res.body);
          if (bad.length) failures.push({ code, action: a.id, path: p, problem: bad.join('; ') });
          else ok++;
        }
      }
      const out = {
        at: Date.now(),
        checked,
        ok,
        skipped,
        skips,
        failures,
        summary: `${ok} of ${checked} checked actions match their screens; ${failures.length} problem(s); ${skipped} skipped.`,
      };
      KV().get(K) ? KV().update(K, { v: out }) : KV().insert({ id: K, v: out });
      ctx.log.audit(r, 'b7.ui_contract.run', { checked, ok, failures: failures.length });
      return out;
    });
    ctx.route('GET', '/api/v1/b7/ui-contract/last', { need: 'admin' }, () => ({
      last: KV().get(K)?.v || null,
      note: KV().get(K) ? null : 'Not run yet',
    }));
  },
});
