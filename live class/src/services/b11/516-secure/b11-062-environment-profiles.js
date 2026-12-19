// B11-062: per-environment settings profiles (development, staging, production): a stored overlay applied to the system settings at start, with validation and a drift report (LC-498).
import { multi, sget, act, kvGet, kvSet } from '../../../lib/b11.js';
export const PROFILES = ['development', 'staging', 'production'];
export const REQUIRED_PRODUCTION = { mfaRequiredRoles: v => Array.isArray(v) && v.includes('admin') };
export function validateOverlay(overlay, known) {
  const errs = [];
  for (const [k, v] of Object.entries(overlay || {})) {
    if (!(k in known)) {
      errs.push('unknown setting ' + k);
      continue;
    }
    if (typeof known[k] !== typeof v || Array.isArray(known[k]) !== Array.isArray(v))
      errs.push(`${k} must be ${Array.isArray(known[k]) ? 'a list' : typeof known[k]}`);
  }
  return errs;
}
export const drift = (a, b) => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys]
    .filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    .map(k => ({ key: k, a: a[k] ?? null, b: b[k] ?? null }));
};
export default multi({
  id: 'environment-profiles',
  code: 'B11-062',
  group: 'secure11',
  order: 4162,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-498': [
      'B',
      'Development, staging and production settings overlays are stored, validated against the real settings keys, applied at start according to LC_PROFILE, and compared for drift',
    ],
  },
  name: 'Settings profiles per environment with drift report',
  summary:
    'Keeps a named overlay of system settings for development, staging and production. The one named in LC_PROFILE is applied when the system starts; an overlay with an unknown key or the wrong type is refused. A comparison shows how two profiles differ so staging cannot silently drift from production.',
  actions: [
    sget('Profiles', '/api/v1/b11/profiles', { type: 'kv', path: 'result' }, { auto: true, who: ['admin'] }),
    act(
      'compare',
      'Compare staging with production',
      'GET',
      '/api/v1/b11/profiles/drift?a=staging&b=production',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'key', label: 'Setting' },
          { key: 'a', label: 'staging' },
          { key: 'b', label: 'production' },
        ],
      },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const KEY = 'b11:profiles';
    const all = () => kvGet(ctx, KEY, {});
    const active = () => process.env.LC_PROFILE || 'development';
    const apply = () => {
      const ov = all()[active()];
      if (!ov) return [];
      const errs = validateOverlay(ov, ctx.sysconf);
      if (errs.length) {
        ctx.kit.alert({
          kind: 'profile.invalid',
          key: 'profile',
          severity: 'warn',
          text: 'Settings profile is invalid: ' + errs[0],
          ttlMs: 3600000,
        });
        return errs;
      }
      Object.assign(ctx.sysconf, ov);
      ctx.db.t('kv').update('sysconf', { v: ctx.sysconf });
      return [];
    };
    apply();
    ctx.route('GET', '/api/v1/b11/profiles', { need: 'admin' }, () => ({
      result: {
        active: active(),
        profiles: Object.fromEntries(PROFILES.map(p => [p, all()[p] || null])),
        keys: Object.keys(ctx.sysconf),
      },
    }));
    ctx.route('PUT', '/api/v1/b11/profiles/:name', { need: 'admin' }, r => {
      if (!PROFILES.includes(r.params.name)) throw new ctx.HttpError(404, 'unknown_profile');
      const b = ctx.validate(r.body, { overlay: 'obj' });
      const errs = validateOverlay(b.overlay, ctx.sysconf);
      if (r.params.name === 'production')
        for (const [k, ok] of Object.entries(REQUIRED_PRODUCTION))
          if (k in b.overlay && !ok(b.overlay[k])) errs.push(k + ' is not acceptable for production');
      if (errs.length) throw new ctx.HttpError(422, 'overlay_invalid', { errors: errs });
      const next = { ...all(), [r.params.name]: b.overlay };
      kvSet(ctx, KEY, next);
      ctx.log.audit(r, 'profile.saved', { name: r.params.name, keys: Object.keys(b.overlay) });
      return { result: { saved: r.params.name, appliesAfterRestart: r.params.name === active() } };
    });
    ctx.route('GET', '/api/v1/b11/profiles/drift', { need: 'admin' }, r => {
      const a = all()[r.query.a] || {},
        b = all()[r.query.b] || {};
      return { result: { rows: drift(a, b) } };
    });
  },
});
