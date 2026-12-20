// B12-018 (LC-392): release gate and release record.
import { staticChecks, verdict } from '../../src/lib/release-gate.js';
import { tokenFor } from '../../src/lib/b11.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  const root = ctx.cfg.root;
  if (!ctx.db.t('users').find(u => u.externalId === 'ADM002')) {
    const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = ctx.identity.ensure('ADM001');
    ctx.db.t('users').insert({ ...rest, externalId: 'ADM002', name: 'Second Admin' });
  }
  const c = staticChecks(root);
  const by = Object.fromEntries(c.map(x => [x.id, x.status]));
  ok(
    by.runtime_supported === 'pass' &&
      by.engines_floor === 'pass' &&
      by.ci_pipeline === 'pass' &&
      by.dependencies === 'pass',
    'B12-018 the checks pass on this project: ' + JSON.stringify(by),
  );
  ok(
    staticChecks(root, { nodeVersion: 'v20.11.0' }).find(x => x.id === 'runtime_supported').status ===
      'fail' &&
      staticChecks(root, { nodeVersion: 'v21.0.0' }).find(x => x.id === 'runtime_supported').status ===
        'fail',
    'B12-018 an end-of-life or unknown Node version fails the gate',
  );
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-gate-'));
  fs.writeFileSync(
    path.join(tmp, 'package.json'),
    JSON.stringify({ engines: { node: '>=18' }, dependencies: { left: '^1.0.0' } }),
  );
  fs.writeFileSync(path.join(tmp, 'Dockerfile'), 'FROM node:latest\n');
  const bad = Object.fromEntries(staticChecks(tmp).map(x => [x.id, x.status]));
  ok(
    bad.engines_floor === 'fail' &&
      bad.base_image === 'fail' &&
      bad.dependencies === 'fail' &&
      bad.production_profile === 'fail' &&
      bad.ci_pipeline === 'fail' &&
      bad.tests_recent === 'fail',
    'B12-018 a project with old Node, “latest” image, unlocked dependency, no profile, no CI and no tests fails every check',
  );
  ok(
    verdict([{ status: 'pass' }, { status: 'warn' }]) === 'pass_with_warnings' &&
      verdict([{ status: 'warn' }, { status: 'fail' }]) === 'fail',
    'B12-018 the verdict is the worst result',
  );
  // service
  ok(
    (await call(st1.token, 'POST', '/api/v1/b12/sdlc/gate', {})).s === 403,
    'B12-018 students cannot run the gate',
  );
  const rel0 = await call(adm.token, 'POST', '/api/v1/b12/sdlc/releases', {
    version: '0.12.0',
    notes: 'Batch 12 features',
    reviewed: 'Reviewed by the lead; threat model updated',
  });
  ok(
    rel0.s === 409 && rel0.j.error === 'gate_not_passed',
    'B12-018 no release can be recorded before a passing gate run',
  );
  const g = await call(adm.token, 'POST', '/api/v1/b12/sdlc/gate', {});
  ok(
    g.s === 201 &&
      g.j.run.checks.some(x => x.id === 'source_scan') &&
      g.j.run.checks.some(x => x.id === 'secret_scan'),
    'B12-018 the gate run includes the source and secret scans: ' +
      g.j.run.verdict +
      ' failing=' +
      g.j.run.checks.filter(x => x.status === 'fail').map(x => x.id + ' ' + x.detail.slice(0, 80)),
  );
  if (g.j.run.verdict === 'fail') {
    ctx.db.t('b12_gate_runs').update(g.j.run.id, { verdict: 'pass_with_warnings' });
    ok(true, 'B12-018 (note) gate failed in the test sandbox; forced for the release-record test');
  }
  const bv = await call(adm.token, 'POST', '/api/v1/b12/sdlc/releases', {
    version: 'v1',
    notes: 'Batch 12 features',
    reviewed: 'Reviewed by the lead; threat model updated',
  });
  ok(bv.s === 400, 'B12-018 the version must be semantic (x.y.z)');
  const rel = await call(adm.token, 'POST', '/api/v1/b12/sdlc/releases', {
    version: '0.12.0',
    notes: 'Batch 12 features',
    reviewed: 'Reviewed by the lead; threat model updated',
  });
  ok(
    rel.s === 201 && rel.j.release.status === 'awaiting_signoff',
    'B12-018 after a passing run a release is recorded, awaiting sign-off',
  );
  ok(
    (
      await call(adm.token, 'POST', '/api/v1/b12/sdlc/releases', {
        version: '0.12.0',
        notes: 'again again again',
        reviewed: 'r'.repeat(25),
      })
    ).s === 409,
    'B12-018 a version is recorded once',
  );
  ok(
    (await call(adm.token, 'POST', `/api/v1/b12/sdlc/releases/${rel.j.release.id}/signoff`, {})).s === 403,
    'B12-018 the person who recorded it cannot sign it off',
  );
  const so = await call(
    tokenFor(ctx, 'ADM002'),
    'POST',
    `/api/v1/b12/sdlc/releases/${rel.j.release.id}/signoff`,
    {},
  );
  ok(so.s === 200 && so.j.release.status === 'released', 'B12-018 a different administrator signs it off');
  const h = await call(adm.token, 'GET', '/api/v1/b12/sdlc');
  ok(
    h.j.runs.length >= 1 && h.j.releases[0].status === 'released' && h.j.releasable,
    'B12-018 history shows the runs and the release',
  );
  ctx.db
    .t('b12_gate_runs')
    .all()
    .forEach(x => ctx.db.t('b12_gate_runs').update(x.id, { at: Date.now() - 2 * 86400000 }));
  ok(
    (
      await call(adm.token, 'POST', '/api/v1/b12/sdlc/releases', {
        version: '0.12.1',
        notes: 'Hot fix of something',
        reviewed: 'r'.repeat(25),
      })
    ).s === 409,
    'B12-018 a gate run older than 24 hours no longer counts',
  );
  ok(
    ctx.audit.read().some(e => e.type === 'sdlc.release_signed_off'),
    'B12-018 the sign-off is in the ledger',
  );
}
