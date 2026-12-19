// B12-022: the unit suites run through the admin page and all pass.
export default async function (t, W) {
  const { call, ok } = t;
  const { adm, st1 } = W;
  ok(
    (await call(st1.token, 'POST', '/api/v1/b12/tests/unit/run', {})).s === 403 &&
      (await call(st1.token, 'GET', '/api/v1/b12/tests/unit')).s === 403,
    'B12-022 students cannot run or read the unit suites',
  );
  const g0 = await call(adm.token, 'GET', '/api/v1/b12/tests/unit');
  ok(
    g0.s === 200 && g0.j.available.length === 6 && g0.j.available.every(a => a.exists),
    'B12-022 the six suites exist',
  );
  const t0 = Date.now();
  const st = await call(adm.token, 'POST', '/api/v1/b12/tests/unit/run', {});
  ok(st.s === 202 && st.j.started, 'B12-022 starting a run answers at once (202)');
  ok(
    (await call(adm.token, 'POST', '/api/v1/b12/tests/unit/run', {})).s === 409,
    'B12-022 a second run cannot start while one is running',
  );
  let gg;
  for (let i = 0; i < 400; i++) {
    await new Promise(x => setTimeout(x, 500));
    gg = await call(adm.token, 'GET', '/api/v1/b12/tests/unit');
    if (!gg.j.running && gg.j.last) break;
  }
  const r = { s: gg.s, j: gg.j.last };
  const bySuite = Object.fromEntries((r.j.suites || []).map(s => [s.file, `${s.pass}/${s.tests}`]));
  ok(
    r.s === 200 && r.j.ok && r.j.tests >= 45 && r.j.fail === 0,
    `B12-022 all unit suites pass: ${r.j.pass}/${r.j.tests} in ${Math.round((Date.now() - t0) / 1000)} s ${JSON.stringify(bySuite)}${r.j.ok ? '' : ' FAILING: ' + JSON.stringify((r.j.suites || []).flatMap(s => s.failing))}`,
  );
  ok(
    ['LC-591', 'LC-594', 'LC-596', 'LC-599', 'LC-600', 'LC-603', 'LC-606'].every(row =>
      r.j.suites.some(s => s.rows.includes(row) && s.exit === 0 && s.tests > 0),
    ),
    'B12-022 every one of the seven test rows has a passing suite behind it',
  );
  const g = await call(adm.token, 'GET', '/api/v1/b12/tests/unit');
  ok(g.j.last?.ok === true, 'B12-022 the last result is kept for the gate and auditors');
}
