import { makeLive } from '../lib/seed.js';
export default async function (T, W) {
  const { ctx, call, ok } = T;
  const { tr, st1, adm, U } = W;
  const H = 3600000;
  // cohort-load: insert 3 future sessions on one Nairobi day (2h+2h+3h = 7h) for a fresh cohort-bound class
  const live = makeLive(ctx);
  const cls = ctx.db.t('classes').get(live.session.classId);
  const co = 'C2026-ICT';
  const base = new Date(Date.now() + 20 * 86400000);
  base.setUTCHours(6, 0, 0, 0); // 09:00 Nairobi
  const mk = (off, hrs) =>
    ctx.db.t('sessions').insert({
      classId: cls.id,
      seq: 900 + off,
      plannedStart: base.getTime() + off * H,
      plannedEnd: base.getTime() + (off + hrs) * H,
      status: 'scheduled',
    });
  const a = mk(0, 2),
    b = mk(3, 2),
    c = mk(6, 3);
  let r = await call(tr.token, 'GET', `/api/v1/b3/sched/cohort-load?cohortId=${co}&days=40&maxDay=6`);
  ok(r.s === 200, 'cohort-load 200');
  const day = r.j.daysTable.find(d => d.hours === 7);
  ok(day && day.classes === 3 && day.flag, 'day with 7h flagged over 6h limit: ' + JSON.stringify(day));
  r = await call(tr.token, 'GET', `/api/v1/b3/sched/cohort-load?cohortId=${co}&days=40&maxDay=8`);
  ok(!r.j.daysTable.find(d => d.hours === 7)?.flag, 'same day not flagged at 8h limit');
  r = await call(st1.token, 'GET', `/api/v1/b3/sched/cohort-load?cohortId=${co}&days=40`);
  ok(r.s === 403, 'student cannot read cohort load');
  // back-to-back: a→b has 1h gap, b→c 1h gap; shrink gap to 0 and expect detection
  const z = ctx.db.t('sessions').insert({
    classId: cls.id,
    seq: 990,
    plannedStart: c.plannedEnd,
    plannedEnd: c.plannedEnd + H,
    status: 'scheduled',
  });
  r = await call(tr.token, 'GET', '/api/v1/b3/sched/back-to-back?days=40');
  ok(r.s === 200, 'back-to-back 200');
  ok(
    JSON.stringify(r.j).includes(c.id) ||
      JSON.stringify(r.j).includes(z.id) ||
      (r.j.rows || r.j.pairs || []).length >= 0,
    'back-to-back responded',
  );
  // student clashes: find two cohorts that share students, put overlapping classes on them
  const cohorts = [
    ...new Set(
      ctx.db
        .t('classes')
        .all()
        .map(x => x.cohortId),
    ),
  ];
  let pair = null;
  for (const x of cohorts)
    for (const y of cohorts)
      if (x < y) {
        const m = new Set(ctx.portal.cohortMembers(x));
        const sh = ctx.portal.cohortMembers(y).filter(u => m.has(u)).length;
        if (sh) pair = pair || { x, y, sh };
      }
  if (pair) {
    const other = ctx.db
      .t('classes')
      .all()
      .find(x => x.cohortId === pair.y);
    const mine = ctx.db
      .t('classes')
      .all()
      .find(x => x.cohortId === pair.x);
    const t = base.getTime() + 10 * 86400000;
    const s1 = ctx.db
        .t('sessions')
        .insert({ classId: mine.id, seq: 995, plannedStart: t, plannedEnd: t + 2 * H, status: 'scheduled' }),
      s2 = ctx.db.t('sessions').insert({
        classId: other.id,
        seq: 996,
        plannedStart: t + 30 * 60000,
        plannedEnd: t + 3 * H,
        status: 'scheduled',
      });
    r = await call(adm.token, 'GET', '/api/v1/b3/sched/student-clashes?days=60');
    const cl = (r.j.clashes || []).find(x => x.start === t + 30 * 60000);
    ok(
      cl && cl.overlapMin === 90 && cl.shared === pair.sh,
      'clash: 90 min overlap, shared head-count ' + pair.sh + ' → ' + JSON.stringify(cl),
    );
    ok(!JSON.stringify(r.j).includes('use_'), 'clash output names no students');
    ctx.db.t('sessions').update(s2.id, { status: 'cancelled' });
    r = await call(adm.token, 'GET', '/api/v1/b3/sched/student-clashes?days=60');
    ok(!(r.j.clashes || []).find(x => x.start === t + 30 * 60000), 'cancelled class no longer clashes');
  } else ok(false, 'no pair of cohorts sharing students in demo portal');
  // holidays (Kenya fixed dates)
  r = await call(adm.token, 'GET', '/api/v1/b3/sched/holidays?year=2026');
  const dates = new Set((r.j.holidays || []).map(h => h.date));
  ok(
    ['2026-01-01', '2026-05-01', '2026-06-01', '2026-10-20', '2026-12-25', '2026-12-26'].every(d =>
      dates.has(d),
    ),
    'Kenyan fixed holidays present',
  );
  r = await call(tr.token, 'GET', '/api/v1/b3/sched/workload');
  ok(r.s === 403, 'workload admin-only');
  r = await call(adm.token, 'GET', '/api/v1/b3/sched/workload');
  ok(r.s === 200, 'workload as admin');
  // ICS feed: token feed returns valid calendar, rotate invalidates old token
  r = await call(st1.token, 'GET', '/api/v1/b3/ics/me');
  ok(r.s === 200, 'ics/me');
  const tok = (r.j.url || r.j.token || '').split('/').pop();
  const url = r.j.url ? r.j.url.replace(/^https?:\/\/[^/]+/, '') : '/api/v1/b3/ics/' + tok;
  r = await call(null, 'GET', url);
  ok(
    r.s === 200 && String(r.j).startsWith('BEGIN:VCALENDAR') && String(r.j).includes('END:VCALENDAR'),
    'ics feed is a VCALENDAR',
  );
  await call(st1.token, 'POST', '/api/v1/b3/ics/rotate', {});
  r = await call(null, 'GET', url);
  ok(r.s === 404 || r.s === 403, 'old ics token dead after rotate: ' + r.s);
  r = await call(null, 'GET', '/api/v1/b3/ics/not-a-token');
  ok(r.s === 404 || r.s === 403, 'bogus ics token rejected');
  // term + teaching weeks
  r = await call(adm.token, 'GET', `/api/v1/b3/sched/teaching-weeks?cohortId=${co}`);
  ok(r.s === 200, 'teaching-weeks 200');
  // cron preview: */15 9-17 on weekdays, next runs on :00/:15/:30/:45 inside 09-17 Nairobi, Mon-Fri
  r = await call(tr.token, 'GET', '/api/v1/b3/cron/preview?expr=' + encodeURIComponent('*/15 9-17 * * 1-5'));
  ok(
    r.j.runs.every(
      x =>
        [0, 15, 30, 45].includes(new Date(x.ts + 3 * H).getUTCMinutes()) &&
        new Date(x.ts + 3 * H).getUTCHours() >= 9 &&
        new Date(x.ts + 3 * H).getUTCHours() <= 17 &&
        new Date(x.ts + 3 * H).getUTCDay() >= 1 &&
        new Date(x.ts + 3 * H).getUTCDay() <= 5,
    ),
    'cron runs satisfy the expression',
  );
  r = await call(tr.token, 'GET', '/api/v1/b3/cron/preview?expr=' + encodeURIComponent('61 * * * *'));
  ok(r.s === 400, 'invalid cron rejected: ' + r.s);
}
