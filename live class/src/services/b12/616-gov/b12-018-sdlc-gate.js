// B12-018 (LC-392): the secure-development process as a gate with a record. Runs the static release checks (supported Node runtime, pinned base image, dependencies, production profile, CI pipeline, clean recent tests) plus the in-system source and secret scans, keeps each run, and will only record a release when a gate run from the last 24 hours passed and a different administrator signs it off.
import { multi, sget, act } from '../../../lib/b12.js';
import { staticChecks, verdict } from '../../../lib/release-gate.js';
const TEST_PATH = /^(tools\/tests?\d*|tools\/lib|tools\/smoke)/;
export default multi({
  id: 'sdlc-gate',
  code: 'B12-018',
  group: 'gov12',
  order: 6018,
  who: ['admin', 'auditor'],
  st: 'B',
  closes: {
    'LC-392': [
      'B',
      'Secure development gate: supported runtime and image, dependency policy, production profile, CI pipeline, clean recent tests, source and secret scans; every run is kept and a release is recorded only after a passing run and a second administrator’s sign-off. Code review by people and threat modelling remain human work',
    ],
  },
  name: 'Release gate and release record',
  limit:
    'Automated checks and the sign-off record. Human code review and threat modelling are not replaced; the sign-off is where a person attests to them.',
  summary:
    'Press “Run the gate” before a release. It checks that Node is still supported and the container image is pinned, that dependencies follow policy, that the production settings contain no demo switches, that CI exists, that the latest tests are clean and recent, and that the source and secret scanners find nothing serious outside test files. A release can be recorded only if the gate passed in the last 24 hours, and a different administrator must sign it off.',
  actions: [
    sget(
      'Gate history and releases',
      '/api/v1/b12/sdlc',
      { type: 'kv' },
      { who: ['admin', 'auditor'], auto: true },
    ),
    act('run', 'Run the gate', 'POST', '/api/v1/b12/sdlc/gate', { type: 'kv' }, { who: ['admin'] }),
    act(
      'release',
      'Record a release',
      'POST',
      '/api/v1/b12/sdlc/releases',
      { type: 'kv' },
      {
        who: ['admin'],
        fields: [
          { name: 'version', type: 'text', label: 'Version' },
          { name: 'notes', type: 'text', label: 'What changed' },
          { name: 'reviewed', type: 'text', label: 'Code review and threat-model notes' },
        ],
      },
    ),
    act(
      'signoff',
      'Sign off (different administrator)',
      'POST',
      '/api/v1/b12/sdlc/releases/:id/signoff',
      { type: 'kv' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const G = () => ctx.db.t('b12_gate_runs'),
      Rl = () => ctx.db.t('b12_releases');
    const DAY = 86400000;
    const scanner = async (p, filter) => {
      const rt = ctx.routeTable.find(x => x.method === 'GET' && x.p === p);
      const o = await rt.handler({ user: { role: 'admin' }, query: {}, headers: {} });
      return filter(o.rows || []);
    };
    const run = async by => {
      const checks = staticChecks(ctx.cfg.root);
      const src = await scanner('/api/v1/b6/security/source-scan', rows =>
        rows.filter(x => x.severity === 'high' && !TEST_PATH.test(x.file)),
      );
      checks.push({
        id: 'source_scan',
        label: 'No high-severity findings in the source scan (outside test files)',
        status: src.length ? 'fail' : 'pass',
        detail: src.length
          ? src
              .slice(0, 5)
              .map(x => `${x.file}:${x.line} ${x.rule}`)
              .join('; ')
          : 'none',
      });
      const sec = await scanner('/api/v1/b6/security/secret-scan', rows =>
        rows.filter(x => !TEST_PATH.test(x.file)),
      );
      checks.push({
        id: 'secret_scan',
        label: 'No secrets committed outside test files',
        status: sec.length ? 'fail' : 'pass',
        detail: sec.length
          ? sec
              .slice(0, 5)
              .map(x => `${x.file}:${x.line} ${x.rule}`)
              .join('; ')
          : 'none',
      });
      const g = G().insert({ at: Date.now(), by, checks, verdict: verdict(checks) });
      return g;
    };
    ctx.b12 = Object.assign(ctx.b12 || {}, { sdlc: { run } });
    const lastPass = () =>
      G()
        .where(g => g.verdict !== 'fail' && Date.now() - g.at < DAY)
        .sort((a, b) => b.at - a.at)[0];
    ctx.route('GET', '/api/v1/b12/sdlc', { need: 'any', roles: ['admin', 'auditor'] }, () => ({
      runs: G()
        .all()
        .sort((a, b) => b.at - a.at)
        .slice(0, 10)
        .map(g => ({
          id: g.id,
          at: g.at,
          by: g.by,
          verdict: g.verdict,
          failing: g.checks.filter(c => c.status === 'fail').map(c => c.id),
        })),
      latest:
        G()
          .all()
          .sort((a, b) => b.at - a.at)[0] || null,
      releases: Rl()
        .all()
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 20),
      releasable: !!lastPass(),
    }));
    ctx.route('POST', '/api/v1/b12/sdlc/gate', { need: 'admin', status: 201 }, async r => {
      const g = await run(r.user.id);
      ctx.log.audit(
        r,
        'sdlc.gate_run',
        { verdict: g.verdict, failing: g.checks.filter(c => c.status === 'fail').map(c => c.id) },
        g.id,
      );
      return { run: g };
    });
    ctx.route('POST', '/api/v1/b12/sdlc/releases', { need: 'admin', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        version: 'str:3..40',
        notes: 'str:10..1000',
        reviewed: 'str:20..1000',
      });
      if (!/^\d+\.\d+\.\d+([-+][\w.]+)?$/.test(b.version))
        throw new ctx.HttpError(400, 'version_must_be_semver');
      const g = lastPass();
      if (!g)
        throw new ctx.HttpError(409, 'gate_not_passed', {
          hint: 'run the gate; it must pass within the last 24 hours',
        });
      if (Rl().find(x => x.version === b.version)) throw new ctx.HttpError(409, 'version_exists');
      const x = Rl().insert({ ...b, gateRunId: g.id, status: 'awaiting_signoff', requestedBy: r.user.id });
      ctx.log.audit(r, 'sdlc.release_requested', { version: b.version, gate: g.id }, x.id);
      return { release: x };
    });
    ctx.route('POST', '/api/v1/b12/sdlc/releases/:id/signoff', { need: 'admin' }, r => {
      const x = Rl().get(r.params.id);
      if (!x || x.status !== 'awaiting_signoff') throw new ctx.HttpError(404, 'no_release_waiting');
      if (x.requestedBy === r.user.id) throw new ctx.HttpError(403, 'second_administrator_required');
      const y = Rl().update(x.id, { status: 'released', signedOffBy: r.user.id, signedOffAt: Date.now() });
      ctx.log.audit(r, 'sdlc.release_signed_off', { version: x.version, gate: x.gateRunId }, x.id);
      return { release: y };
    });
  },
});
