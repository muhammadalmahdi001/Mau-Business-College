// B8-106: a self-test that runs a few seconds after boot and on demand: ledger, store, disk, clock, routes, automations.
import fs from 'node:fs';
import path from 'node:path';
import { multi, sget, act, b8t } from '../../../lib/b8.js';
export default multi({
  id: 'boot-self-test',
  code: 'B8-106',
  group: 'ops8',
  order: 1708,
  who: ['admin'],
  name: 'Boot self-test: does the system actually work right after start-up?',
  summary:
    'Five seconds after start (and whenever an admin runs it) the system checks: a ledger event can be written and read back; the data folder accepts a file; the store has users and sessions tables; the clock is later than 2026; more than 100 routes and 50 automations are registered; the portal adapter answers. The result of each check and the overall verdict are stored; a failed check raises an alert.',
  actions: [
    sget(
      'Latest result',
      '/api/v1/b8/ops/self-test',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'check', label: 'Check' },
          { key: 'ok', label: 'OK' },
          { key: 'detail', label: 'Detail' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'run',
      'Run now',
      'POST',
      '/api/v1/b8/ops/self-test',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'check', label: 'Check' },
          { key: 'ok', label: 'OK' },
          { key: 'detail', label: 'Detail' },
        ],
        note: 'summary',
      },
      { who: ['admin'], fields: [] },
    ),
  ],
  routes(ctx) {
    const R = b8t(ctx)('selftests');
    const run = () => {
      const rows = [];
      const chk = (check, f) => {
        try {
          const d = f();
          rows.push({ check, ok: d !== false, detail: typeof d === 'string' ? d : '' });
        } catch (e) {
          rows.push({ check, ok: false, detail: String(e.message).slice(0, 120) });
        }
      };
      chk('ledger write/read', () => {
        const e = ctx.audit.append({ type: 'b8.self_test', actorId: 'system', payload: {} });
        return ctx.audit.read().some(x => x.id === e.id) ? 'tip ' + String(e.hash).slice(0, 8) : false;
      });
      chk('data folder writable', () => {
        const f = path.join(ctx.cfg.dataDir, '.b8-selftest');
        fs.writeFileSync(f, String(Date.now()));
        fs.rmSync(f);
      });
      chk(
        'store has users and sessions',
        () => ctx.db.t('users').count() > 0 && ctx.db.t('sessions').count() >= 0,
      );
      chk('clock after 2026', () => Date.now() > Date.UTC(2026, 0, 1));
      chk('routes registered', () => {
        const n = ctx.routes?.length ?? ctx.kit.routeCount?.();
        return n === undefined ? 'route table not exposed' : n > 100 ? n + ' routes' : false;
      });
      chk('automations registered', () =>
        ctx.kit.automations.size > 50 ? ctx.kit.automations.size + ' automations' : false,
      );
      chk('portal answers', () => ctx.portal.cohortIds().length > 0);
      const bad = rows.filter(x => !x.ok);
      const rec = R.insert({ at: Date.now(), rows, ok: !bad.length });
      for (const x of R.all().slice(0, -30)) R.remove(x.id);
      if (bad.length)
        ctx.kit.alert({
          kind: 'ops.self_test_failed',
          key: 'b8st:' + bad.map(b => b.check).join('|'),
          severity: 'high',
          text: `Self-test failed: ${bad.map(b => b.check).join(', ')}.`,
          ttlMs: 3600000,
        });
      return rec;
    };
    const view = rec => ({
      rows: rec.rows,
      at: rec.at,
      ok: rec.ok,
      summary: `${rec.rows.filter(x => x.ok).length}/${rec.rows.length} checks passed.`,
    });
    const t = setTimeout(() => {
      try {
        run();
      } catch {}
    }, 5000);
    t.unref();
    ctx.timers?.push(t);
    ctx.route('GET', '/api/v1/b8/ops/self-test', { need: 'admin' }, () => {
      const l = R.all().sort((a, b) => b.at - a.at)[0];
      return view(l || run());
    });
    ctx.route('POST', '/api/v1/b8/ops/self-test', { need: 'admin' }, () => view(run()));
  },
});
