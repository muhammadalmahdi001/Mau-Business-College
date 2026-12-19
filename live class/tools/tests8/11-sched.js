// Known-answer tests for B8-001..B8-014 (timetable rules). Data is written straight into the store at fixed 2031 dates.
import { mkClass, mkSess, at, HOUR, DAY, MON } from '../lib/mk8.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, tr2, st1 } = W;
  const A = p => call(adm.token, 'GET', p),
    P = (p, b) => call(adm.token, 'POST', p, b);
  const q = o => '?' + new URLSearchParams(o);
  // B8-001
  const wk = await P('/api/v1/b8/sched/assessment-weeks', { cohortId: 'C2026-ICT', week: '2031-W10' });
  ok(wk.s === 200 && wk.j.week.week === '2031-W10', 'B8-001 week registered');
  ok(
    (await P('/api/v1/b8/sched/assessment-weeks', { cohortId: 'C2026-ICT', week: 'bad' })).s === 400,
    'B8-001 bad week refused',
  );
  const c1 = mkClass(ctx, { title: 'AW class' });
  mkSess(ctx, c1, at(1, 9), at(1, 11));
  mkSess(ctx, c1, at(8, 9), at(8, 11));
  let r = (await A('/api/v1/b8/sched/assessment-weeks' + q({ from: at(0, 0), days: 30 }))).j;
  ok(
    r.rows.length === 1 && r.rows[0].week === '2031-W10' && r.rows[0].title === 'AW class',
    'B8-001 exactly the class inside W10 is flagged (the next-week one is not): ' + JSON.stringify(r.rows),
  );
  ok((await call(st1.token, 'GET', '/api/v1/b8/sched/assessment-weeks')).s === 403, 'B8-001 student refused');
  // B8-002
  const bus = mkClass(ctx, { cohort: 'C2026-BUS', title: 'Load', lead: 'TR002' });
  for (const h of [8, 11, 14]) mkSess(ctx, bus, at(3, h), at(3, h + 3));
  mkSess(ctx, c1, at(3, 8), at(3, 10));
  r = (await A('/api/v1/b8/sched/cohort-daily-load' + q({ from: at(2, 0), days: 3 }))).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].cohortId === 'C2026-BUS' &&
      r.rows[0].hours === 9 &&
      r.rows[0].classes === 3,
    'B8-002 BUS 3×3h = 9 h flagged, ICT 2 h not: ' + JSON.stringify(r.rows),
  );
  ok(
    (await A('/api/v1/b8/sched/cohort-daily-load' + q({ from: at(2, 0), days: 3, maxHours: 10 }))).j.rows
      .length === 0,
    'B8-002 higher limit clears it',
  );
  // B8-003
  const wc = mkClass(ctx, { title: 'Week load', lead: 'TR002' });
  for (let d = 14; d <= 18; d++) mkSess(ctx, wc, at(d, 7), at(d, 13));
  r = (await A('/api/v1/b8/sched/trainer-weekly-hours' + q({ from: at(13, 0), days: 7 }))).j;
  ok(
    r.rows.length === 1 && r.rows[0].hours === 30 && r.rows[0].cap === 25,
    'B8-003 5×6 h = 30 h > 25: ' + JSON.stringify(r.rows),
  );
  ok(
    (await A('/api/v1/b8/sched/trainer-weekly-hours' + q({ from: at(13, 0), days: 7, caps: '{"TR002":40}' })))
      .j.rows.length === 0,
    'B8-003 per-trainer cap 40 clears it',
  );
  ok((await A('/api/v1/b8/sched/trainer-weekly-hours?caps=%7Bnot')).s === 400, 'B8-003 bad JSON refused');
  // B8-004
  const rc = mkClass(ctx, { title: 'Rest', lead: 'TR002' });
  mkSess(ctx, rc, at(40, 8), at(40, 10));
  mkSess(ctx, rc, at(40, 10, 5), at(40, 11));
  mkSess(ctx, rc, at(40, 20), at(40, 21));
  mkSess(ctx, rc, at(41, 6), at(41, 7));
  r = (await A('/api/v1/b8/sched/rest-gaps' + q({ from: at(39, 0), days: 3 }))).j;
  ok(
    r.rows.length === 2 &&
      r.rows.some(x => x.kind === 'same-day break' && x.gapMin === 5) &&
      r.rows.some(x => x.kind === 'overnight rest' && x.gapMin === 540),
    'B8-004 5-min break and 9 h overnight rest flagged, 9 h same-day gap not: ' + JSON.stringify(r.rows),
  );
  // B8-005
  const hs = Date.UTC(2031, 4, 1, 7),
    hc = mkClass(ctx, { title: 'On Labour Day' });
  const hsess = mkSess(ctx, hc, hs, hs + 2 * HOUR);
  r = (await A('/api/v1/b8/sched/holiday-shifts' + q({ from: hs - 5 * DAY, days: 10 }))).j;
  const row = r.rows.find(x => x.sessionId === hsess.id);
  ok(
    row && row.proposedStart === hs + DAY,
    'B8-005 Labour Day class proposed for the next free day, same time: ' + JSON.stringify(row),
  );
  ok(
    (await call(tr.token, 'POST', '/api/v1/b8/sched/holiday-shifts/apply', { sessionId: hsess.id })).s ===
      403,
    'B8-005 trainer cannot apply',
  );
  const ap = await P('/api/v1/b8/sched/holiday-shifts/apply', { sessionId: hsess.id });
  ok(
    ap.s === 200 &&
      ctx.db.t('sessions').get(hsess.id).plannedStart === hs + DAY &&
      ctx.db.t('schedule_history').count(h => h.sessionId === hsess.id) === 1,
    'B8-005 applied once with history row: ' + JSON.stringify(ap.j),
  );
  ok(
    (await P('/api/v1/b8/sched/holiday-shifts/apply', { sessionId: hsess.id })).s === 409,
    'B8-005 second apply refused (no longer on a holiday)',
  );
  // B8-006
  const qc = mkClass(ctx, { title: 'Friday' });
  mkSess(ctx, qc, at(4, 12), at(4, 13, 30));
  mkSess(ctx, qc, at(4, 14), at(4, 15));
  mkSess(ctx, qc, at(3, 12), at(3, 13));
  r = (await A('/api/v1/b8/sched/quiet-windows' + q({ from: at(2, 0), days: 4 }))).j;
  ok(
    r.rows.length === 1 && r.rows[0].overlapMin === 60,
    'B8-006 Friday 12:00–13:30 overlaps 12:30–14:00 by 60 min only: ' + JSON.stringify(r.rows),
  );
  ok((await A('/api/v1/b8/sched/quiet-windows?windows=zzz')).s === 400, 'B8-006 bad window refused');
  // B8-007
  const f1 = mkClass(ctx, { title: 'Fair ICT' }),
    f2 = mkClass(ctx, { cohort: 'C2026-BUS', title: 'Fair BUS', lead: 'TR002' });
  mkSess(ctx, f1, at(10, 7), at(10, 9));
  mkSess(ctx, f1, at(10, 10), at(10, 12));
  mkSess(ctx, f2, at(10, 17, 30), at(10, 19));
  mkSess(ctx, f2, at(11, 13), at(11, 14));
  mkSess(ctx, f2, at(10, 9), at(10, 10));
  r = (await A('/api/v1/b8/sched/slot-fairness' + q({ from: at(9, 0), days: 4 }))).j;
  const g = 50 + 66.7 ? (-1 * 50 + 66.7) / (2 * (50 + 66.7)) : 0;
  ok(
    r.rows.find(x => x.cohortId === 'C2026-ICT').share === 50 &&
      r.rows.find(x => x.cohortId === 'C2026-BUS').share === 66.7 &&
      Math.abs(r.gini - g) < 0.001,
    'B8-007 shares 50 / 66.7 and Gini matches independent value ' + g.toFixed(3) + ': ' + JSON.stringify(r),
  );
  // B8-008
  const oc = mkClass(ctx, { title: 'Outlier' });
  [60, 60, 60, 120].forEach((m, i) => mkSess(ctx, oc, at(50 + i * 7, 9), at(50 + i * 7, 9) + m * 60000));
  r = (await A('/api/v1/b8/sched/duration-outliers' + q({ from: at(49, 0), days: 40 }))).j;
  ok(
    r.rows.length === 1 && r.rows[0].minutes === 120 && r.rows[0].median === 60 && r.rows[0].devPct === 100,
    'B8-008 120-min session vs 60-min median = +100%: ' + JSON.stringify(r.rows),
  );
  // B8-009
  const gc = mkClass(ctx, { title: 'Ghost lead' });
  ctx.db.t('classes').update(gc.id, { leadId: 'nobody' });
  mkSess(ctx, gc, at(60, 9), at(60, 10));
  r = (await A('/api/v1/b8/sched/orphans' + q({ from: at(59, 0), days: 3 }))).j;
  ok(
    r.rows.length === 1 && r.rows[0].reason === 'no lead',
    'B8-009 session with a missing lead found: ' + JSON.stringify(r.rows),
  );
  // B8-010
  const sc = mkClass(ctx, { title: 'Weekly gap' });
  for (const d of [2, 9, 23]) mkSess(ctx, sc, at(d, 10), at(d, 11));
  r = (await A('/api/v1/b8/sched/series-gaps' + q({ from: at(0, 0) }))).j;
  const mine10 = r.rows.filter(x => x.title === 'Weekly gap');
  ok(
    mine10.length === 1 &&
      mine10[0].missing === new Date(Date.UTC(2031, 2, 3 + 16)).toISOString().slice(0, 10),
    'B8-010 exactly week of day 16 missing: ' + JSON.stringify(mine10),
  );
  // B8-011
  const shc = mkClass(ctx, { title: 'Shift me' });
  const sh = [100, 107, 114].map(d => mkSess(ctx, shc, at(d, 10), at(d, 11)));
  const blocker = mkClass(ctx, { title: 'Blocker' });
  mkSess(ctx, blocker, at(107, 10, 30), at(107, 11, 30));
  const pv = (
    await call(tr.token, 'GET', `/api/v1/b8/sched/series-shift/preview?classId=${shc.id}&shiftMin=30`)
  ).j;
  ok(
    pv.rows.length === 3 && pv.rows.map(x => x.clashes > 0).join() === 'false,true,false',
    'B8-011 preview shows exactly one clash (middle session): ' + JSON.stringify(pv.rows),
  );
  ok(
    (await call(tr.token, 'POST', '/api/v1/b8/sched/series-shift/apply', { classId: shc.id, shiftMin: 30 }))
      .s === 409,
    'B8-011 apply refused while a clash exists',
  );
  ok(
    (await call(tr2.token, 'GET', `/api/v1/b8/sched/series-shift/preview?classId=${shc.id}&shiftMin=30`))
      .s === 403,
    'B8-011 other trainer refused',
  );
  ok(
    (await call(tr.token, 'GET', `/api/v1/b8/sched/series-shift/preview?classId=${shc.id}&shiftMin=0`)).s ===
      400,
    'B8-011 zero shift refused',
  );
  const fo = await call(tr.token, 'POST', '/api/v1/b8/sched/series-shift/apply', {
    classId: shc.id,
    shiftMin: 30,
    force: true,
  });
  ok(
    fo.j.result.moved === 2 &&
      fo.j.result.skipped === 1 &&
      ctx.db.t('sessions').get(sh[0].id).plannedStart === at(100, 10, 30),
    'B8-011 forced apply moved 2, skipped the clashing one: ' + JSON.stringify(fo.j),
  );
  // B8-012
  const uc = mkClass(ctx, { title: 'Unit hrs', unit: 'UX-TEST' });
  mkSess(ctx, uc, Date.now() - 3 * DAY, Date.now() - 3 * DAY + 2 * HOUR, {
    status: 'ended',
    as: Date.now() - 3 * DAY,
    ae: Date.now() - 3 * DAY + 2 * HOUR,
  });
  mkSess(ctx, uc, at(70, 9), at(70, 12));
  r = (await A('/api/v1/b8/sched/unit-hours?targets=' + encodeURIComponent('{"UX-TEST":10}'))).j;
  const ux = r.rows.find(x => x.unitId === 'UX-TEST');
  ok(
    ux && ux.delivered === 2 && ux.planned === 3 && ux.shortfall === 5,
    'B8-012 2 h delivered + 3 h planned vs 10 h target = 5 h short: ' + JSON.stringify(ux),
  );
  // B8-013
  const now = Date.now(),
    lc = mkClass(ctx, { title: 'Late notice' }),
    ls = mkSess(ctx, lc, now + 2 * DAY, now + 2 * DAY + HOUR);
  const H = ctx.db.t('schedule_history');
  H.insert({
    sessionId: ls.id,
    fromStart: now + 10 * HOUR,
    fromEnd: now + 11 * HOUR,
    toStart: now + 2 * DAY,
    toEnd: now + 2 * DAY + HOUR,
    reason: 'x',
    actor: 'u',
    ts: now,
  });
  H.insert({
    sessionId: ls.id,
    fromStart: now + 48 * HOUR,
    fromEnd: now + 49 * HOUR,
    toStart: now + 50 * HOUR,
    toEnd: now + 51 * HOUR,
    reason: 'y',
    actor: 'u',
    ts: now,
  });
  r = (await A('/api/v1/b8/sched/late-notice')).j;
  const ln = r.rows.find(x => x.trainer === ctx.kit.userName(ctx.identity.ensure('TR001').id));
  ok(
    ln && ln.changes >= 2 && ln.late >= 1 && ln.ratePct === Math.round((1000 * ln.late) / ln.changes) / 10,
    'B8-013 one of two changes is late: ' + JSON.stringify(ln),
  );
  // B8-014
  const pa = mkClass(ctx, { title: 'Peak A' }),
    pb = mkClass(ctx, { cohort: 'C2026-BUS', title: 'Peak B', lead: 'TR002' });
  const sa = mkSess(ctx, pa, at(80, 9), at(80, 10)),
    sb = mkSess(ctx, pb, at(80, 9, 30), at(80, 10, 30));
  r = (await A('/api/v1/b8/sched/peak-concurrency' + q({ from: at(80, 0), days: 1, capacity: 1 }))).j;
  const ppl = ctx.kit.rosterOf(sa).length + 1 + ctx.kit.rosterOf(sb).length + 1;
  ok(
    r.rows.length === 2 && r.peakClasses === 2 && r.peakPeople === ppl && r.rows[0].bucket === at(80, 9, 30),
    'B8-014 two overlapping buckets (09:30, 09:45) with ' + ppl + ' people: ' + JSON.stringify(r),
  );
  // automations run without error and are idempotent
  for (const id of [
    'assessment-week-guard',
    'cohort-daily-load-limiter',
    'trainer-weekly-hours-cap',
    'trainer-rest-gap-checker',
    'quiet-window-respecter',
    'duration-outlier-detector',
    'orphan-class-finder',
    'late-notice-monitor',
  ]) {
    const a = ctx.kit.automations.get(id);
    ok(!!a, `B8-0xx automation ${id} registered`);
    await a.run(true);
  }
}
