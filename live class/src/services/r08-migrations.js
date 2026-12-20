import fs from 'node:fs';
import path from 'node:path';
export default {
  id: 'schema-migrations',
  order: 0.9,
  codes: {
    'LC-553': [
      'P',
      'Versioned data migrations run at boot with recorded schema version',
      'Forward-only; rollback = restore encrypted backup (documented plan)',
    ],
    'LC-554': [
      'P',
      'Repeatable environments via Dockerfile, docker-compose and .env.example',
      'No staging/prod pipeline',
    ],
    'LC-555': ['B', 'Secrets generated into git-ignored data/ or taken from environment, never in source'],
  },
  init(ctx) {
    const steps = [
      { v: 1, name: 'baseline', up: () => {} },
      {
        v: 2,
        name: 'add-integration-defaults',
        up: c => {
          c.sysconf.libraryDomains ??= ['library.measur.ac.ke'];
          c.sysconf.mfaRequiredRoles ??= ['admin', 'auditor'];
          c.db.t('kv').update('sysconf', { v: c.sysconf });
        },
        down: c => {
          delete c.sysconf.libraryDomains;
          delete c.sysconf.mfaRequiredRoles;
          c.db.t('kv').update('sysconf', { v: c.sysconf });
        },
      },
    ];
    const row =
      ctx.db.t('kv').get('schema') || ctx.db.t('kv').insert({ id: 'schema', v: { version: 0, history: [] } });
    ctx.migrations = { steps, row };
    const pending = steps.filter(s => s.v > row.v.version);
    if (pending.length) {
      try {
        const dir = path.join(ctx.cfg.dataDir, 'migrations');
        fs.mkdirSync(dir, { recursive: true });
        const f = path.join(ctx.cfg.dataDir, 'db.json');
        if (fs.existsSync(f)) fs.copyFileSync(f, path.join(dir, `pre-v${pending[0].v}-${Date.now()}.json`));
      } catch {}
    }
    for (const s of steps)
      if (s.v > row.v.version) {
        s.up(ctx);
        row.v.version = s.v;
        row.v.history.push({ v: s.v, name: s.name, at: Date.now() });
        ctx.db.t('kv').update('schema', { v: row.v });
      }
    ctx.route('GET', '/api/v1/admin/schema', { need: 'admin' }, () => row.v);
  },
};
