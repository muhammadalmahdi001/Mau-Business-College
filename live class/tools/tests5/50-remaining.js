// Targeted tests for B5-006, B5-011, B5-014, B5-022 and B5-100.
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { tr, adm, U, lastIct } = W;
  const CO = 'C2026-ICT';
  const A = ['present', 'late', 'left_early'];
  const G = (tok, p) => call(tok, 'GET', p);
  const s = ctx.db.t('sessions').get(lastIct);
  const u3 = U('ST003').id;
  // B5-006: force one early exit 20 minutes before the end and check the profile
  const a = ctx.db.t('attendance').find(x => x.sessionId === lastIct && x.userId === u3);
  ctx.db.t('attendance').update(a.id, {
    technicalStatus: 'left_early',
    officialStatus: 'left_early',
    computed: { ...a.computed, lastDepartedAt: s.actualEnd - 20 * 60000 },
  });
  const el = (await G(tr.token, `/api/v1/b5/learners/early-leavers?cohortId=${CO}`)).j;
  const mine = el.rows.find(r => r.name === ctx.kit.userName(u3));
  ok(
    mine && mine.times >= 1 && mine.maxMin >= 20 && mine.maxMin < 20.1,
    'B5-006 20-minute early exit measured',
  );
  // B5-011: recompute excused share per student
  const ex = (await G(tr.token, `/api/v1/b5/learners/excused-share?cohortId=${CO}&th=1`)).j;
  const sess = ctx.kit.endedSessions({ cohortId: CO });
  let okE = ex.rows.length > 0;
  for (const r of ex.rows) {
    const u = ctx.kit.cohortUserIds(CO).find(x => ctx.kit.userName(x) === r.name);
    let e = 0,
      n = 0;
    for (const x of sess) {
      const at = ctx.db.t('attendance').find(y => y.sessionId === x.id && y.userId === u);
      const st = at ? ctx.kit.statusOf(at) : null;
      if (st === 'excused') {
        e++;
        n++;
      } else if (st && ['absent', ...A].includes(st)) n++;
    }
    if (r.excused !== e || r.total !== n) okE = false;
  }
  ok(okE, 'B5-011 excused and recorded counts match raw');
  // B5-014: hours attended equal the raw sum for the first row
  const ir = (await G(tr.token, `/api/v1/b5/learners/interaction-rate?cohortId=${CO}`)).j;
  const r0 = ir.rows[0];
  const uu = ctx.kit.cohortUserIds(CO).find(x => ctx.kit.userName(x) === r0.name);
  let ms = 0;
  for (const x of sess) {
    const at = ctx.db.t('attendance').find(y => y.sessionId === x.id && y.userId === uu);
    if (at?.computed?.attendedMs > 0) ms += at.computed.attendedMs;
  }
  ok(
    Math.abs(r0.hours - Math.round(ms / 36000) / 100) < 0.011 &&
      ir.rows.every((r, i) => i === 0 || ir.rows[i - 1].perHour <= r.perHour),
    'B5-014 attended hours equal raw sum, sorted by rate',
  );
  // B5-022: sample count equals raw arrivals in the cohort excluding this class
  const ca = (await G(tr.token, `/api/v1/sessions/${lastIct}/b5/cutoff-advice`)).j;
  let n = 0;
  for (const x of sess) {
    if (x.id === lastIct) continue;
    for (const at of ctx.kit.attendanceOf(x.id))
      if (A.includes(ctx.kit.statusOf(at)) && ctx.kit.lateMin(x, at) !== null) n++;
  }
  ok(
    ca.samples === n && (ca.suggestedLateMin === undefined || ca.suggestedLateMin % 5 === 0),
    `B5-022 ${ca.samples} historical arrivals = ${n}, suggestion in 5-minute steps`,
  );
  // B5-100: password-spray signature and rate-limit counts
  for (let i = 0; i < 6; i++)
    ctx.bus.emit('auth.failed', { ip: '10.9.9.9', path: '/api/v1/auth/login', externalId: 'X' + i });
  ctx.bus.emit('ratelimit', { path: '/api/v1/auth/login' });
  ctx.bus.emit('ratelimit', { path: '/api/v1/auth/login' });
  const rp = (await G(adm.token, '/api/v1/b5/platform/ratelimit-pressure')).j;
  ok(
    rp.limited.find(x => x.path === '/api/v1/auth/login').count === 2 &&
      rp.failedLogins.find(x => x.source === '10.9.9.9').sprayLike === true &&
      rp.failedLogins.find(x => x.source === '10.9.9.9').distinctAccounts === 6,
    'B5-100 spray-like source and rate-limit count',
  );
}
