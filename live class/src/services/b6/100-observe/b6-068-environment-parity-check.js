// B6-068: compares the settings of deployment profiles (deploy/*.env files) and shows which keys exist in one environment but not another, and which security-relevant keys are weaker in production.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl } from '../../../lib/b6.js';
const SEC = ['LC_ENV', 'LC_BACKUP_KEY', 'LC_TURN_SECRET', 'LC_WITNESS_DIR', 'LC_ANCHOR_DIR', 'LC_TLS_CERT'];
const parse = t =>
  Object.fromEntries(
    t
      .split('\n')
      .map(l => l.trim())
      .filter(l => l && !l.startsWith('#') && l.includes('='))
      .map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  );
export default svc({
  id: 'environment-parity-check',
  code: 'B6-068',
  group: 'observe6',
  order: 714,
  who: ['admin'],
  name: 'Environment parity check: drift between dev, staging and production settings',
  closes: { 'LC-554': ['B', 'Profile files compared key by key with security keys singled out'] },
  summary:
    'Reads deploy/dev.env, deploy/staging.env and deploy/production.env from the project folder (templates are included). Shows each key, which profiles define it, and flags security keys missing in production.',
  actions: [
    get(
      'Parity',
      '/api/v1/b6/observe/env-parity',
      tbl('rows', 'key|Key', 'dev|dev', 'staging|staging', 'production|production', 'flag|Flag'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/observe/env-parity', { need: 'admin' }, () => {
      const dir = path.join(ctx.cfg.root, 'deploy');
      const env = {};
      for (const n of ['dev', 'staging', 'production']) {
        const f = path.join(dir, n + '.env');
        env[n] = fs.existsSync(f) ? parse(fs.readFileSync(f, 'utf8')) : null;
      }
      const keys = [...new Set(Object.values(env).flatMap(e => Object.keys(e || {})))].sort();
      const rows = keys.map(k => {
        const sec = SEC.includes(k);
        const flag =
          env.production && !(k in env.production)
            ? sec
              ? 'MISSING IN PRODUCTION (security)'
              : 'missing in production'
            : sec && env.production?.[k] === ''
              ? 'empty in production'
              : '';
        const show = n =>
          env[n] ? (k in env[n] ? (sec ? '(set)' : env[n][k] || '(empty)') : '—') : 'no file';
        return { key: k, dev: show('dev'), staging: show('staging'), production: show('production'), flag };
      });
      return { rows, files: Object.fromEntries(Object.entries(env).map(([k, v]) => [k, !!v])) };
    });
  },
});
