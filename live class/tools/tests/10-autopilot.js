import { makeLive } from '../lib/seed.js';
export default async function (T, W) {
  const { ctx, call, ok } = T;
  const { tr, st1, st2, adm } = W;
  const live = makeLive(ctx, ['ST002']);
  const sid = live.session.id;
  // readiness: score is exactly the sum of weights of passing checks
  let r = await call(tr.token, 'GET', `/api/v1/b3/auto/readiness/${sid}`);
  const sum = r.j.checks.filter(c => c.pass).reduce((a, c) => a + c.weight, 0),
    tot = r.j.checks.reduce((a, c) => a + c.weight, 0);
  ok(
    r.s === 200 && r.j.score === Math.round((100 * sum) / tot),
    `readiness score ${r.j.score} = ${sum}/${tot}`,
  );
  r = await call(st1.token, 'GET', `/api/v1/b3/auto/readiness/${sid}`);
  ok(r.s === 403, 'student cannot read readiness');
  // overrun extension: exact arithmetic, cap, role
  const before = ctx.db.t('sessions').get(sid).plannedEnd;
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/overrun/extend`, { minutes: 10 });
  ok(
    r.s === 200 && ctx.db.t('sessions').get(sid).plannedEnd === before + 600000,
    'extend adds exactly 10 min',
  );
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/overrun/extend`, { minutes: 120 });
  const r2 = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/overrun/extend`, { minutes: 120 });
  ok(r2.s >= 400 && r2.s < 500, 'extension beyond cap refused: ' + r2.s);
  ok(
    ctx.db.t('sessions').get(sid).plannedEnd - before <= 240 * 60000,
    'total extension never exceeds cap: ' + JSON.stringify([r.s, r.j, r2.j]),
  );
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/overrun/extend`, { minutes: 5 });
  ok(r.s === 403, 'student cannot extend');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/overrun/extend`, { minutes: 0 });
  ok(r.s === 400, 'zero minutes rejected');
  // ending notices: present for members, remaining within planned window
  r = await call(st2.token, 'GET', `/api/v1/sessions/${sid}/ending`);
  ok(
    r.s === 200 && Math.abs(r.j.remainingMs - (r.j.endsAt - Date.now())) < 5000,
    'ending remaining consistent with endsAt',
  );
  // waitlist: refused while seats are free; works when limit reached
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/waitlist/join`, {});
  ok(r.s === 409 && r.j.error === 'seats_available_join_normally', 'waitlist refused while seats free');
  const cap = ctx.seats.limit(ctx.db.t('classes').get(live.session.classId));
  const spy = ctx.seats.limit;
  ctx.seats.limit = () => ctx.seats.occupied(sid);
  try {
    r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/waitlist/join`, {});
    ok(r.s === 200 || r.s === 201, 'join waitlist when full: ' + r.s + JSON.stringify(r.j).slice(0, 100));
    r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/waitlist/me`);
    ok(r.j.queued && r.j.position === 1, 'queued at position 1');
    r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/waitlist`);
    ok(r.j.queue.length === 1 && r.j.queue[0].position === 1, 'staff sees queue');
    r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/waitlist/leave`, {});
    r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/waitlist/me`);
    ok(!r.j.queued, 'left the queue');
  } finally {
    ctx.seats.limit = spy;
  }
  ok(cap >= 1, 'seat limit sane: ' + cap);
}
