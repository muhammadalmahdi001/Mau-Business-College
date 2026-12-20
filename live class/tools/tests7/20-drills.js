// Targeted tests for B7-013..B7-022 (drills). Each drill must pass its own checks and leave no live drill class behind.
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  const A = (m, p, b) => call(adm.token, m, p, b);
  const codes = {
    'seat-race': 'B7-013',
    'restart-rehearsal': 'B7-014',
    'load-ramp': 'B7-015',
    'sse-fanout': 'B7-016',
    'ledger-tamper': 'B7-017',
    'media-failure': 'B7-018',
    'double-submit': 'B7-019',
    idempotency: 'B7-021',
    'hostile-input': 'B7-022',
  };
  for (const [d, code] of Object.entries(codes)) {
    const r = await A('POST', '/api/v1/b7/drill/' + d, {});
    ok(
      r.s === 200 && r.j.failed === 0 && r.j.rows.length >= 3,
      `${code} drill ${d} passes all ${r.j?.rows?.length} checks: ` +
        JSON.stringify((r.j?.rows || []).filter(x => !x.pass)),
    );
  }
  const am = (await A('POST', '/api/v1/b7/drill/authz-matrix', {})).j;
  ok(am.tried > 100, 'B7-020 probed ' + am.tried + ' route/role pairs');
  ok(
    am.violations.length === 0,
    'B7-020 no route answers more than its declared role allows: ' +
      JSON.stringify(am.violations.slice(0, 6)),
  );
  ok(
    (await call(st1.token, 'POST', '/api/v1/b7/drill/seat-race', {})).s === 403,
    'B7-013 students cannot run drills (awaited)',
  );
  ok(
    ctx.db
      .t('sessions')
      .all()
      .filter(s => s.drill && s.status === 'live').length === 0,
    'B7-013 no drill class left live',
  );
  ok(ctx.db.t('b7_drills').all().length >= 9, 'B7-014 every drill run recorded in b7_drills');
  // the drill tamper check must also be able to FAIL: a verifier that accepts a broken chain would make B7-017 meaningless
  const { verifyTail } = await import('../../src/services/b7/111-ops/b7-002-unclean-shutdown-detector.js');
  const ev = JSON.parse(JSON.stringify(ctx.audit.read()));
  ev.splice(Math.floor(ev.length / 2), 1);
  ok(!verifyTail(ev, Infinity).ok, 'B7-017 verifier rejects a ledger with a removed event');
}
