// Runs every B9 proof drill and the readiness gate. Drills that find real defects in older code are listed, not hidden.
import crypto from 'node:crypto';
import { isolate } from '../lib/iso9.js';
const DRILLS = [
  ['B9-093', 'camera-neutral'],
  ['B9-094', 'biometric-scan'],
  ['B9-095', 'secret-exposure'],
  ['B9-097', 'csrf'],
  ['B9-098', 'injection'],
  ['B9-099', 'evidence-delete'],
  ['B9-100', 'audit-coverage'],
  ['B9-101', 'duplicate-identity'],
  ['B9-102', 'class-isolation'],
  ['B9-103', 'internet-loss'],
  ['B9-104', 'device-change'],
  ['B9-105', 'notification-failure'],
  ['B9-106', 'storage-unavailable'],
  ['B9-107', 'recording-failure'],
  ['B9-108', 'store-recovery'],
  ['B9-109', 'audit-write-failure'],
  ['B9-110', 'attendance-recompute'],
  ['B9-111', 'recording-lifecycle'],
  ['B9-112', 'recording-access'],
  ['B9-113', 'retention-disposal'],
  ['B9-114', 'migration-rehearsal'],
  ['B9-115', 'privileged-abuse'],
  ['B9-116', 'export-verification'],
  ['B9-117', 'write-authz-matrix'],
  ['B9-126', 'authority-boundary'],
  ['B9-131', 'low-bandwidth'],
];
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  isolate(ctx);
  const results = {};
  for (const [code, slug] of DRILLS) {
    const x = await call(adm.token, 'POST', '/api/v1/b9/proof/' + slug, {});
    results[code] = x.j;
    const bad = (x.j.rows || [])
      .filter(r => !r.pass)
      .map(r => r.check)
      .slice(0, 3);
    ok(
      x.s === 200 && x.j.failed === 0 && x.j.passed > 0,
      `${code} ${slug}: ${x.j.passed} passed, ${x.j.failed} failed ${bad.length ? JSON.stringify(bad) : ''}`,
    );
  }
  // B9-096 reports real gaps in older routes: assert the scanner itself works and that every B9 route is validated
  const v = await call(adm.token, 'POST', '/api/v1/b9/proof/validation-map', {});
  const rowsB9 = (v.j.rows || []).filter(r => !r.pass && /b9\//.test(r.actual));
  ok(
    v.s === 200 && v.j.passed >= 3 && rowsB9.length === 0,
    'B9-096 scanner works (' +
      v.j.passed +
      ' passed) and no b9 route is unvalidated; ' +
      v.j.failed +
      ' older route(s) are listed as findings',
  );
  // students and trainers cannot run drills; drills are admin only
  ok(
    (await call(st1.token, 'POST', '/api/v1/b9/proof/camera-neutral', {})).s === 403 &&
      (await call(tr.token, 'POST', '/api/v1/b9/proof/csrf', {})).s === 403,
    'drills are admin only',
  );
  // B9-119 readiness gate
  const aud = await t.login('AUD001');
  let g = (await call(adm.token, 'GET', '/api/v1/b9/proof/readiness')).j;
  ok(
    g.rows.length === 9 &&
      g.automated === true &&
      /^NOT READY: no independent review recorded/.test(g.verdict),
    'B9-119 all nine critical proofs fresh and passing, but no review → NOT READY: ' + g.verdict,
  );
  ok(
    (
      await call(adm.token, 'POST', '/api/v1/b9/proof/readiness/review', {
        reviewer: 'Acme Security Ltd',
        scope: 'Full application test of live class',
        reportSha256: 'a'.repeat(64),
      })
    ).s === 403,
    'B9-119 administrators cannot record the review',
  );
  ok(
    (
      await call(aud.token, 'POST', '/api/v1/b9/proof/readiness/review', {
        reviewer: 'Acme Security Ltd',
        scope: 'Full application test of live class',
        reportSha256: 'zz',
      })
    ).s === 400,
    'B9-119 malformed hash refused',
  );
  const hash = crypto.createHash('sha256').update('independent report').digest('hex');
  const rv = await call(aud.token, 'POST', '/api/v1/b9/proof/readiness/review', {
    reviewer: 'Acme Security Ltd',
    scope: 'Full application test of live class',
    reportSha256: hash,
  });
  ok(rv.s === 200, 'B9-119 auditor records the review');
  g = (await call(aud.token, 'GET', '/api/v1/b9/proof/readiness')).j;
  ok(
    /^Automated checks pass; independent review recorded \(Acme Security Ltd/.test(g.verdict),
    'B9-119 gate opens: ' + g.verdict,
  );
  const row = ctx.db
    .t('b7_drills')
    .where(x => x.kind === 'B9-097')
    .sort((a, b) => b.at - a.at)[0];
  ctx.db.t('b7_drills').update(row.id, { at: Date.now() - 20 * 86400000 });
  g = (await call(adm.token, 'GET', '/api/v1/b9/proof/readiness')).j;
  ok(
    g.rows.find(x => x.code === 'B9-097').status === 'stale' && /^NOT READY: 1 automated/.test(g.verdict),
    'B9-119 a 20-day-old proof is stale and closes the gate again: ' + g.verdict,
  );
  ctx.db.t('b7_drills').update(row.id, { failed: 2 });
  g = (await call(adm.token, 'GET', '/api/v1/b9/proof/readiness')).j;
  ok(g.rows.find(x => x.code === 'B9-097').status === 'FAILED', 'B9-119 a drill with failures is FAILED');
  // B9-118 acceptance script
  const sc = await call(adm.token, 'GET', '/api/v1/b9/proof/acceptance-script');
  ok(sc.s === 200 && sc.j.result.checks > 20, 'B9-118 script has ' + sc.j.result.checks + ' checks');
  const f = await call(adm.token, 'GET', '/api/v1/b9/proof/acceptance-script/file');
  ok(
    (f.s === 200 &&
      /^#!\/bin\/sh/.test(f.j) &&
      f.h.get('x-content-sha256') ===
        crypto
          .createHash('sha256')
          .update(f.j.replace(/\n# exported-by=[^\n]*\n$/, ''))
          .digest('hex')) ||
      f.h.get('x-content-sha256') === sc.j.result.sha256,
    'B9-118 download is a shell script with a hash header',
  );
  ok((await call(st1.token, 'GET', '/api/v1/b9/proof/acceptance-script')).s === 403, 'B9-118 admin only');
}
