// B8-105: checks the running configuration for risky values (default portal in production, weak secret, long tokens, open origins).
import { rpt } from '../../../lib/b8.js';
export const lint = (cfg, env) => {
  const out = [],
    add = (severity, key, problem) => out.push({ severity, key, problem });
  const prod = cfg.env === 'production';
  if (prod && cfg.portalAdapter === 'sim')
    add('error', 'LC_PORTAL', 'the simulated portal is active in production');
  if ((cfg.secrets?.tokenSecret || '').length < 32)
    add('error', 'LC_TOKEN_SECRET', 'token secret shorter than 32 characters');
  if (cfg.tokenTtlSec > 86400) add('warn', 'LC_TOKEN_TTL', 'login tokens last longer than 24 hours');
  if (cfg.tokenTtlSec < 600)
    add('warn', 'LC_TOKEN_TTL', 'login tokens last under 10 minutes; users will be signed out mid-class');
  if (prod && !(cfg.allowedOrigins || []).length) add('warn', 'LC_ORIGINS', 'no allowed origins set');
  if ((cfg.allowedOrigins || []).includes('*')) add('error', 'LC_ORIGINS', 'wildcard origin allowed');
  if (prod && env.LC_PUBLIC_URL && !/^https:/.test(env.LC_PUBLIC_URL))
    add('warn', 'LC_PUBLIC_URL', 'public URL is not https');
  if (+env.LC_LOGIN_RATE > 60) add('warn', 'LC_LOGIN_RATE', 'login rate limit above 60 per minute');
  if (env.LC_TRUST_PROXY === '1' && !prod)
    add('note', 'LC_TRUST_PROXY', 'forwarded IPs are trusted; make sure a proxy really sets them');
  if (cfg.hardLimit && cfg.hardLimit !== 21)
    add('warn', 'hardLimit', 'participant hard limit changed from 21');
  if (cfg.dataDir.startsWith(cfg.root + '/') && !cfg.dataDir.startsWith(cfg.root + '/data'))
    add('note', 'LC_DATA_DIR', 'data folder is inside the code folder');
  return out;
};
export default rpt({
  id: 'config-sanity-linter',
  code: 'B8-105',
  group: 'ops8',
  order: 1707,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/ops/config-lint',
  name: 'Config sanity linter: risky settings in the running configuration',
  summary:
    'Checks the live configuration and environment: simulated portal in production (error), token secret under 32 characters (error), wildcard origin (error), token lifetime over 24 h or under 10 min (warn), no origins in production, non-https public URL, login rate above 60/min, trusted proxy headers, changed participant limit, data folder inside the code folder. Values of secrets are never shown.',
  cols: [
    { key: 'severity', label: 'Severity' },
    { key: 'key', label: 'Setting' },
    { key: 'problem', label: 'Problem' },
  ],
  run(ctx) {
    const rows = lint(ctx.cfg, process.env).sort(
      (a, b) => ['error', 'warn', 'note'].indexOf(a.severity) - ['error', 'warn', 'note'].indexOf(b.severity),
    );
    return {
      rows,
      environment: ctx.cfg.env,
      summary: `${rows.filter(x => x.severity === 'error').length} error(s), ${rows.filter(x => x.severity === 'warn').length} warning(s).`,
    };
  },
});
