// B7-007: one list of go-live checks computed from the running configuration; any failed check blocks the “ready” verdict.
import fs from 'node:fs';
import { svc, get, tbl } from '../../../lib/b7.js';
export default svc({
  id: 'go-live-readiness-gate',
  code: 'B7-007',
  closes: { 'LC-498': ['P', 'Environment readiness evaluated from live settings'] },
  group: 'ops7',
  order: 806,
  who: ['admin'],
  name: 'Go-live readiness gate: environment, secrets, storage separation, portal and mail checked in one verdict',
  summary:
    'Checks run against the live process: production mode, allowed origins, a real portal adapter, no default demo password, backup key, separately controlled witness/anchor/backup directories, mail provider, TURN relay, metrics token, TLS or trusted proxy, Node version and free disk. Fail = blocker, warn = decide, pass = fine.',
  actions: [
    get(
      'Readiness',
      '/api/v1/b7/ops/readiness',
      {
        type: 'table',
        rows: 'checks',
        cols: [
          { key: 'level', label: 'Result' },
          { key: 'check', label: 'Check' },
          { key: 'detail', label: 'Detail' },
        ],
        note: 'verdict',
      },
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/ops/readiness', { need: 'admin' }, async () => {
      const e = process.env;
      const checks = [];
      const add = (level, check, detail = '') => checks.push({ level, check, detail });
      const sep = v => v && !String(v).startsWith(ctx.cfg.dataDir);
      ctx.cfg.env === 'production'
        ? add('pass', 'Production mode')
        : add('fail', 'Production mode', 'LC_ENV is “' + ctx.cfg.env + '”');
      ctx.cfg.allowedOrigins.length
        ? add('pass', 'Allowed browser origins set')
        : add('warn', 'Allowed browser origins empty', 'Embedding from the portal needs LC_ORIGINS');
      ctx.cfg.portalAdapter !== 'sim' && e.LC_PORTAL_URL
        ? add('pass', 'Real portal adapter')
        : add(
            'fail',
            'Real portal adapter',
            'Still on the simulated portal (set LC_PORTAL_URL and LC_PORTAL_KEY)',
          );
      let demo = false;
      try {
        demo = !!(await ctx.portal.authenticate('ADM001', 'demo123'));
      } catch {}
      demo
        ? add('fail', 'Demo password disabled', 'ADM001 still accepts demo123')
        : add('pass', 'Demo password disabled');
      e.LC_BACKUP_KEY
        ? add('pass', 'Backup encryption key set')
        : add('fail', 'Backup encryption key set', 'LC_BACKUP_KEY is empty');
      for (const [k, label] of [
        ['LC_ANCHOR_DIR', 'Checkpoint anchor directory'],
        ['LC_WITNESS_DIR', 'Ledger witness directory'],
        ['LC_ANCHOR_MIRROR', 'Anchor mirror directory'],
        ['LC_BACKUP_COPY_DIR', 'Second-location backup directory'],
      ])
        sep(e[k])
          ? add('pass', label + ' outside the data directory')
          : add('warn', label + ' not separate', k + ' is unset or inside the data directory');
      e.LC_SMTP_HOST
        ? add('pass', 'Mail provider configured')
        : add('warn', 'Mail provider configured', 'E-mail goes to the simulated outbox');
      e.LC_TURN_URL
        ? add('pass', 'TURN relay configured')
        : add('warn', 'TURN relay configured', 'Students behind strict NAT may fail to connect');
      e.LC_METRICS_TOKEN
        ? add('pass', 'Metrics endpoint protected')
        : add('warn', 'Metrics endpoint protected', 'LC_METRICS_TOKEN unset');
      e.LC_INTEGRATION_KEY
        ? add('pass', 'Integration service key set')
        : add('warn', 'Integration service key set');
      e.LC_TLS_CERT || e.LC_TLS_KEY || e.LC_TRUSTED_PROXIES
        ? add('pass', 'TLS or trusted reverse proxy declared')
        : add(
            'warn',
            'TLS or trusted reverse proxy declared',
            'Neither built-in TLS nor LC_TRUSTED_PROXIES is set',
          );
      +process.versions.node.split('.')[0] >= 20
        ? add('pass', 'Node 20 or newer', process.version)
        : add('fail', 'Node 20 or newer', process.version);
      try {
        const s = fs.statfsSync(ctx.cfg.dataDir);
        const free = s.bavail / s.blocks;
        free > 0.15
          ? add('pass', 'Free disk above 15%', Math.round(free * 100) + '% free')
          : add('fail', 'Free disk above 15%', Math.round(free * 100) + '% free');
      } catch {
        add('warn', 'Free disk above 15%', 'could not read');
      }
      ctx.cfg.secrets.tokenSecret.length >= 32
        ? add('pass', 'Token secret length')
        : add('fail', 'Token secret length');
      const fails = checks.filter(c => c.level === 'fail').length,
        warns = checks.filter(c => c.level === 'warn').length;
      return {
        ready: fails === 0,
        fails,
        warns,
        verdict: fails
          ? `NOT READY: ${fails} blocker(s), ${warns} warning(s)`
          : `No blockers (${warns} warning(s) to decide)`,
        checks: checks.sort(
          (a, b) => ({ fail: 0, warn: 1, pass: 2 })[a.level] - { fail: 0, warn: 1, pass: 2 }[b.level],
        ),
      };
    });
  },
});
