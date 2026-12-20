// B12-008 (LC-581): the full-disk ledger drill runs for real.
export default async function (t, W) {
  const { call, ok } = t;
  const { adm, st1 } = W;
  const t0 = Date.now();
  const r = await call(adm.token, 'POST', '/api/v1/b12/arch/ledger-full-disk-drill', {});
  const rows = r.j.rows || r.j.result?.rows || [];
  const failed = rows.filter(x => x.pass === false);
  ok(
    r.s === 200 && rows.length >= 8 && failed.length === 0,
    `B12-008 full-disk ledger drill (${rows.length} checks, ${Date.now() - t0} ms)${failed.length ? ' FAILED: ' + failed.map(f => f.check + ' → ' + f.actual).join('; ') : ''}`,
  );
  const h = await call(adm.token, 'GET', '/api/v1/b12/ledger/health');
  ok(
    h.s === 200 && h.j.health.ok === true && typeof h.j.freeBytes === 'number',
    'B12-008 the live ledger reports healthy with free space',
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b12/ledger/health')).s === 403,
    'B12-008 students cannot read ledger health',
  );
}
