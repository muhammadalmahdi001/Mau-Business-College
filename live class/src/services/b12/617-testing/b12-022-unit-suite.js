// B12-022 (LC-591, LC-594, LC-596, LC-599, LC-600, LC-603, LC-606): the unit-test framework and its suites. Zero dependencies: tests under tools/unit use node:test and boot an isolated server each. This service runs them from the administrator’s page, one process per suite, and keeps the result so the release gate and auditors can see it.
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { multi, sget, act } from '../../../lib/b12.js';
export const SUITES = [
  {
    file: 'rules.test.js',
    rows: ['LC-591'],
    title:
      'Critical business rules (tokens, login, role gates, enrolment, recording notice, attendance precedence, clashes, replay protection, class policy)',
  },
  {
    file: 'capacity.test.js',
    rows: ['LC-594', 'LC-596'],
    title:
      'Session capacity and concurrent admission (25 at once, repeated bursts, one student ten times, a freed seat, staff always admitted)',
  },
  {
    file: 'audit-chain.test.js',
    rows: ['LC-599'],
    title: 'Audit chain verification (alter, delete, swap, duplicate, forge, recompute, restart)',
  },
  {
    file: 'checkpoints.test.js',
    rows: ['LC-600'],
    title:
      'Signed audit checkpoints (signature, tamper, unknown key, rollback, key rotation, key files, offline verifier)',
  },
  {
    file: 'upload-security.test.js',
    rows: ['LC-603'],
    title:
      'File-upload security (disguised executables, scripts, EICAR, type list, content match, size, hostile names, permissions)',
  },
  {
    file: 'portal-recovery.test.js',
    rows: ['LC-606'],
    title:
      'Portal integration failure and recovery (breaker, stale reads, fail-fast login, outbound retries, signatures, re-queue)',
  },
];
const parse = out => {
  const t = [...out.matchAll(/^(not )?ok \d+ - (.+)$/gm)].map(m => ({
    name: m[2].replace(/ # .*/, ''),
    pass: !m[1],
  }));
  const sum = k => +(new RegExp('^# ' + k + ' (\\d+)', 'm').exec(out)?.[1] || 0);
  return { tests: sum('tests'), pass: sum('pass'), fail: sum('fail'), cases: t };
};
export default multi({
  id: 'unit-suite',
  code: 'B12-022',
  group: 'testing12',
  order: 6022,
  who: ['admin', 'auditor'],
  st: 'B',
  closes: Object.fromEntries(
    SUITES.flatMap(s => s.rows.map(r => [r, ['B', `Unit suite tools/unit/${s.file}: ${s.title}`]])),
  ),
  name: 'Unit-test suites run from the admin page',
  summary:
    'Runs the six unit-test suites (node:test, no installation needed): business rules, capacity and concurrent admission, audit-chain verification, signed checkpoints, file-upload security, and portal failure and recovery. Each suite starts its own throw-away server, so the live system is untouched. The last result is kept. Also runnable on a command line with “npm run unit”.',
  actions: [
    sget(
      'Last unit-test run',
      '/api/v1/b12/tests/unit',
      { type: 'table', path: 'suites', columns: ['file', 'rows', 'pass', 'fail', 'ms'] },
      { who: ['admin', 'auditor'], auto: true },
    ),
    act(
      'run',
      'Start all unit suites',
      'POST',
      '/api/v1/b12/tests/unit/run',
      { type: 'kv' },
      { who: ['admin'], confirm: 'Run the unit suites now? It takes about a minute and uses extra memory.' },
    ),
  ],
  routes(ctx) {
    const dir = path.join(ctx.cfg.root, 'tools', 'unit');
    let last = null,
      running = false;
    const runOne = s =>
      new Promise(res => {
        const t0 = Date.now();
        const env = { ...process.env, LC_PORT: '', PORT: '0' };
        delete env.LC_DATA_DIR;
        const c = spawn(process.execPath, ['--test', path.join(dir, s.file)], {
          cwd: ctx.cfg.root,
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let out = '';
        c.stdout.on('data', d => (out += d));
        c.stderr.on('data', d => (out += d));
        const to = setTimeout(() => c.kill('SIGKILL'), 240000);
        c.on('exit', code => {
          clearTimeout(to);
          const p = parse(out);
          res({
            file: s.file,
            rows: s.rows,
            title: s.title,
            exit: code,
            ...p,
            failing: p.cases.filter(x => !x.pass).map(x => x.name),
            ms: Date.now() - t0,
          });
        });
      });
    const runAll = async () => {
      const suites = [];
      for (const s of SUITES) suites.push(await runOne(s));
      last = {
        at: Date.now(),
        suites,
        ok: suites.every(s => s.exit === 0 && s.fail === 0 && s.tests > 0),
        tests: suites.reduce((n, s) => n + s.tests, 0),
        pass: suites.reduce((n, s) => n + s.pass, 0),
        fail: suites.reduce((n, s) => n + s.fail, 0),
      };
      return last;
    };
    ctx.b12 = Object.assign(ctx.b12 || {}, { unitSuite: { runAll, last: () => last } });
    ctx.route('GET', '/api/v1/b12/tests/unit', { need: 'any', roles: ['admin', 'auditor'] }, () => ({
      available: SUITES.map(s => ({
        file: s.file,
        rows: s.rows,
        exists: fs.existsSync(path.join(dir, s.file)),
      })),
      running,
      last,
      suites: last?.suites || [],
    }));
    ctx.route('POST', '/api/v1/b12/tests/unit/run', { need: 'admin', status: 202 }, r => {
      if (running) throw new ctx.HttpError(409, 'already_running');
      running = true;
      ctx.log.audit(r, 'tests.unit_started', {});
      runAll()
        .then(x =>
          ctx.audit.append({
            type: 'tests.unit_finished',
            payload: { ok: x.ok, tests: x.tests, fail: x.fail },
          }),
        )
        .catch(e => ctx.log.error('unit_suite_failed', { msg: e.message }))
        .finally(() => {
          running = false;
        });
      return { started: true, hint: 'poll GET /api/v1/b12/tests/unit until running is false' };
    });
  },
});
