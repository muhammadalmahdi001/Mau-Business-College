// Known-answer tests for B9-001..B9-012 (timetable). Dates are fixed in 2031 (MON = Monday 2031-03-03).
import { mkClass, mkSess, at, HOUR, DAY, MON, ended } from '../lib/mk8.js';
import { isolate } from '../lib/iso9.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  isolate(ctx);
  const A = p => call(adm.token, 'GET', p);
  const q = o => '?' + new URLSearchParams(o);
  // B9-001 lunch guard
  const bus = mkClass(ctx, { cohort: 'C2026-BUS', title: 'Long block' });
  mkSess(ctx, bus, at(1, 11), at(1, 14));
  const ict = mkClass(ctx, { title: 'Split' });
  mkSess(ctx, ict, at(1, 8), at(1, 10));
  mkSess(ctx, ict, at(1, 14), at(1, 16));
  let r = (await A('/api/v1/b9/sched/lunch-break' + q({ from: at(0, 0), days: 5 }))).j;
  ok(
    r.rows.length === 1 && r.rows[0].cohortId === 'C2026-BUS' && r.rows[0].blockMin === 180,
    'B9-001 only the 11:00–14:00 block covers lunch: ' + JSON.stringify(r.rows),
  );
  mkSess(ctx, ict, at(1, 10), at(1, 14));
  r = (await A('/api/v1/b9/sched/lunch-break' + q({ from: at(0, 0), days: 5 }))).j;
  ok(
    r.rows.some(x => x.cohortId === 'C2026-ICT' && x.blockMin === 480),
    'B9-001 adjoining classes merge into one 08:00–16:00 block (480 min)',
  );
  ok((await A('/api/v1/b9/sched/lunch-break?lunchTo=bad')).s === 400, 'B9-001 bad window refused');
  // B9-002 working hours
  isolate(ctx);
  const wc = mkClass(ctx, { title: 'Odd hours', lead: 'TR002' });
  mkSess(ctx, wc, at(2, 6), at(2, 8));
  mkSess(ctx, wc, at(2, 19), at(2, 21));
  mkSess(ctx, wc, at(2, 9), at(2, 11));
  r = (await A('/api/v1/b9/sched/working-hours' + q({ from: at(1, 0), days: 5 }))).j;
  ok(
    r.rows.length === 2 &&
      r.rows.some(x => x.issue === 'starts early' && x.outsideMin === 60) &&
      r.rows.some(x => x.issue === 'ends late' && x.outsideMin === 60),
    'B9-002 06:00 start is 60 min early, 21:00 end is 60 min late, 09:00–11:00 is fine: ' +
      JSON.stringify(r.rows),
  );
  ok((await call(st1.token, 'GET', '/api/v1/b9/sched/working-hours')).s === 403, 'B9-002 student refused');
  // B9-003 weekends
  isolate(ctx);
  const we = mkClass(ctx, { title: 'Weekend', lead: 'TR002' });
  mkSess(ctx, we, at(5, 9), at(5, 11));
  mkSess(ctx, we, at(6, 9), at(6, 11));
  mkSess(ctx, we, at(4, 9), at(4, 11));
  r = (await A('/api/v1/b9/sched/weekends' + q({ from: at(0, 0), days: 14 }))).j;
  ok(
    r.rows.length === 2 &&
      r.rows
        .map(x => x.dow)
        .sort()
        .join() === 'Sat,Sun',
    'B9-003 Saturday and Sunday listed, Friday not: ' + JSON.stringify(r.rows.map(x => x.dow)),
  );
  // B9-004 reschedule churn
  isolate(ctx);
  const rc = mkClass(ctx, { title: 'Moved' });
  const ms = mkSess(ctx, rc, at(3, 9), at(3, 11));
  const H = (from, to) =>
    ctx.db.t('schedule_history').insert({
      sessionId: ms.id,
      fromStart: from,
      toStart: to,
      reason: 'drill',
      actor: W.U('TR001').id,
      ts: Date.now(),
    });
  H(at(3, 9), at(3, 10));
  H(at(3, 10), at(3, 12));
  H(at(3, 12), at(3, 11));
  r = (await A('/api/v1/b9/sched/reschedule-churn')).j;
  ok(
    r.rows.length === 1 && r.rows[0].moves === 3 && r.rows[0].shiftHours === 4,
    'B9-004 3 moves of 1 h + 2 h + 1 h = 4 h: ' + JSON.stringify(r.rows),
  );
  ok(
    (await A('/api/v1/b9/sched/reschedule-churn?minMoves=4')).j.rows.length === 0,
    'B9-004 higher threshold clears it',
  );
  // B9-005 sequence audit
  isolate(ctx);
  const sq = mkClass(ctx, { title: 'Numbering' });
  for (const n of [1, 2, 2, 4]) mkSess(ctx, sq, at(10 + n, 9), at(10 + n, 10), { seq: n });
  r = (await A('/api/v1/b9/sched/sequence-audit')).j;
  ok(
    r.rows.length === 1 && r.rows[0].duplicates === '2' && r.rows[0].missing === '3',
    'B9-005 duplicate 2 and missing 3 found: ' + JSON.stringify(r.rows),
  );
  // B9-006 booking lead time
  isolate(ctx);
  const lc = mkClass(ctx, { title: 'Lead', lead: 'TR002' });
  [[2 * DAY], [2 * DAY], [12 * HOUR], [4 * DAY]].forEach(([lead], i) => {
    const s = mkSess(ctx, lc, at(20 + i, 9), at(20 + i, 10));
    ctx.db.t('sessions').update(s.id, { createdAt: s.plannedStart - lead });
  });
  r = (await A('/api/v1/b9/sched/lead-time?sinceDays=3650')).j;
  const lr = r.rows.find(x => x.trainer === ctx.kit.userName(W.U('TR002').id));
  ok(
    lr && lr.sessions === 4 && lr.medianDays === 2 && lr.minHours === 12 && lr.under24Pct === 25,
    'B9-006 median 2 d, shortest 12 h, 25% under a day: ' + JSON.stringify(lr),
  );
  // B9-007 weekday balance
  isolate(ctx);
  const wb = mkClass(ctx, { title: 'Even' });
  for (let d = 0; d < 5; d++) mkSess(ctx, wb, at(d, 9), at(d, 10));
  const wu = mkClass(ctx, { cohort: 'C2026-BUS', title: 'Stacked' });
  for (let k = 0; k < 4; k++) mkSess(ctx, wu, at(1 + 7 * k, 9), at(1 + 7 * k, 10));
  r = (await A('/api/v1/b9/sched/weekday-balance?cohortId=C2026-ICT')).j;
  const lw = new Date(Date.now() + 3 * 3600000).getUTCDay();
  const cnt = [1, 1, 1, 1, 1].map(
    (v, i) =>
      v +
      (lw === i + 1 &&
      ctx.db
        .t('sessions')
        .all()
        .some(x => x.status === 'live' && ctx.kit.cls(x).cohortId === 'C2026-ICT')
        ? 1
        : 0),
  );
  const tot = cnt.reduce((a, b) => a + b),
    Hh = -cnt.reduce((a, c) => a + (c / tot) * Math.log(c / tot), 0),
    want = Math.round((Hh / Math.log(5)) * 1000) / 1000;
  ok(
    r.evenness === want && r.weekendClasses === (lw === 0 || lw === 6 ? 1 : 0),
    'B9-007 five weekdays (plus today’s live class) → evenness equals the independently coded entropy ' +
      want +
      ': ' +
      r.evenness,
  );
  r = (await A('/api/v1/b9/sched/weekday-balance?cohortId=C2026-BUS')).j;
  ok(
    r.evenness === 0 && r.rows.find(x => x.day === 'Tue').classes === 4,
    'B9-007 four Tuesdays → evenness 0',
  );
  ok((await A('/api/v1/b9/sched/weekday-balance?cohortId=nope')).s === 400, 'B9-007 unknown cohort refused');
  // B9-008 length standard
  isolate(ctx);
  const lg = mkClass(ctx, { title: 'Lengths' });
  mkSess(ctx, lg, at(1, 9), at(1, 9, 47));
  mkSess(ctx, lg, at(2, 9), at(2, 9, 20));
  mkSess(ctx, lg, at(3, 9), at(3, 10));
  r = (await A('/api/v1/b9/sched/length-standard' + q({ from: at(0, 0), days: 10 }))).j;
  ok(
    r.rows.length === 2 &&
      r.rows.some(x => x.minutes === 47 && x.problem === 'not a multiple of 15') &&
      r.rows.some(x => x.minutes === 20 && /shorter than 30/.test(x.problem) && /multiple/.test(x.problem)),
    'B9-008 47 min and 20 min flagged, 60 min fine: ' + JSON.stringify(r.rows),
  );
  // B9-009 quiet weekdays
  isolate(ctx);
  const qc = mkClass(ctx, { cohort: 'C2026-BUS', title: 'Monday only' });
  mkSess(ctx, qc, at(0, 9), at(0, 10));
  r = (await A('/api/v1/b9/sched/quiet-weekdays' + q({ cohortId: 'C2026-BUS', from: at(0, 0), days: 7 }))).j;
  ok(
    r.rows.map(x => x.dow).join() === 'Tue,Wed,Thu,Fri',
    'B9-009 Tuesday to Friday are quiet, Monday busy, weekend skipped: ' +
      JSON.stringify(r.rows.map(x => x.dow)),
  );
  // B9-010 cadence
  isolate(ctx);
  const reg = mkClass(ctx, { title: 'Weekly' }),
    irr = mkClass(ctx, { title: 'Erratic' });
  [0, 7, 14, 21].forEach(d => mkSess(ctx, reg, at(d, 9), at(d, 10)));
  [0, 1, 11, 13, 33].forEach(d => mkSess(ctx, irr, at(d, 9), at(d, 10)));
  r = (await A('/api/v1/b9/sched/cadence')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].title === 'Erratic' &&
      r.rows[0].longestGapDays === 20 &&
      r.rows[0].meanGapDays === 8.3,
    'B9-010 only the erratic series is flagged (gaps 1, 10, 2, 20): ' + JSON.stringify(r.rows),
  );
  // B9-011 trainer dependency
  isolate(ctx);
  const dep = mkClass(ctx, { cohort: 'C2026-BUS', title: 'Solo', lead: 'TR002' });
  for (let k = 0; k < 6; k++) mkSess(ctx, dep, at(k, 9), at(k, 10));
  const mix = mkClass(ctx, { title: 'Shared', lead: 'TR001' });
  for (let k = 0; k < 3; k++) mkSess(ctx, mix, at(k, 11), at(k, 12));
  const mix2 = mkClass(ctx, { title: 'Shared 2', lead: 'TR002' });
  for (let k = 0; k < 2; k++) mkSess(ctx, mix2, at(k, 14), at(k, 15));
  r = (await A('/api/v1/b9/sched/trainer-dependency')).j;
  ok(
    r.rows.length === 1 && r.rows[0].cohortId === 'C2026-BUS' && r.rows[0].sharePct === 100,
    'B9-011 only BUS (100% one trainer) flagged, ICT 60% not: ' + JSON.stringify(r.rows),
  );
  // B9-012 overrun
  isolate(ctx);
  const ov = mkClass(ctx, { title: 'Overrun', lead: 'TR002' });
  [15, 5, 25].forEach((m, i) => {
    const s = ended(ctx, ov, at(30 + i, 9), 60);
    ctx.db.t('sessions').update(s.id, { actualEnd: s.plannedEnd + m * 60000 });
  });
  r = (await A('/api/v1/b9/sched/overrun-league?sinceDays=3650')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].meanOverMin === 15 &&
      r.rows[0].medianOverMin === 15 &&
      r.rows[0].over10Pct === 66.7,
    'B9-012 mean 15, median 15, 2 of 3 over 10 min: ' + JSON.stringify(r.rows),
  );
}
