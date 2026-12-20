// Known-answer tests for B9-067..B9-075 (security reviews over the ledger and tables).
import { mkLive, mkClass, ended } from '../lib/mk8.js';
import { isolate, past, rowOf } from '../lib/iso9.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  isolate(ctx);
  const A = p => call(adm.token, 'GET', p);
  const uid = e => ctx.identity.ensure(e).id;
  const K = (type, who, extra = {}) =>
    ctx.kit.audit(type, extra.payload || {}, {
      actorId: uid(who),
      actorRole: who.startsWith('ST') ? 'student' : who.startsWith('TR') ? 'trainer' : 'admin',
      ...extra.o,
    });
  // B9-067
  for (const e of ['GHOST1', 'GHOST2', 'GHOST1'])
    ctx.kit.audit('auth.failed', { externalId: e }, { actorRole: 'anon' });
  let r = (await A('/api/v1/b9/secure/failed-login-hours')).j;
  const tot = r.rows.reduce((a, x) => a + x.failures, 0);
  const hr = rowOf(
    r.rows,
    'hour',
    String(new Date(Date.now() + 3 * 3600000).getUTCHours()).padStart(2, '0') + ':00',
  );
  ok(
    tot >= 3 && hr.failures >= 3 && hr.accounts >= 2 && r.rows.length === 24,
    'B9-067 three failures in this hour, two accounts: ' + JSON.stringify(hr),
  );
  ok(
    (await call(tr.token, 'GET', '/api/v1/b9/secure/failed-login-hours')).s === 403,
    'B9-067 trainer refused',
  );
  // B9-068
  for (let i = 0; i < 25; i++) K('b9.test.admin', 'ADM001');
  r = (await A('/api/v1/b9/secure/admin-actions')).j;
  const ar = r.rows[0];
  ok(
    ar.events >= 25 &&
      ar.sharePct === 100 &&
      ar.flag === 'dominant' &&
      /b9\.test\.admin ×25/.test(ar.topTypes),
    'B9-068 one admin wrote all administrator events: ' + JSON.stringify(ar),
  );
  // B9-069 (event written with the clock set to 23:30 Nairobi)
  const real = Date.now,
    nightTs = past(0, 23, 30);
  Date.now = () => nightTs;
  try {
    K('b9.test.night', 'ADM001');
  } finally {
    Date.now = real;
  }
  r = (await A('/api/v1/b9/secure/off-hours-admin?days=3')).j;
  ok(
    r.rows.some(x => x.type === 'b9.test.night' && x.at === nightTs) &&
      !r.rows.some(x => x.type === 'b9.test.admin'),
    'B9-069 the 23:30 admin event is listed and the daytime ones are not: ' + r.total,
  );
  // B9-070
  const inv = ctx.db.t('invites');
  inv.insert({
    createdBy: uid('TR001'),
    createdAt: Date.now(),
    exp: Date.now() - 60000,
    usedAt: Date.now() - 1000,
  });
  for (let i = 0; i < 22; i++)
    inv.insert({ createdBy: uid('TR002'), createdAt: Date.now(), exp: Date.now() + 86400000 });
  r = (await A('/api/v1/b9/secure/invite-misuse')).j;
  ok(
    r.rows.length === 2 &&
      rowOf(r.rows, 'kind', 'used after expiry') &&
      /22 invites/.test(rowOf(r.rows, 'kind', 'invite flood').detail),
    'B9-070 an invite used after expiry and a flood of 22: ' + JSON.stringify(r.rows),
  );
  // B9-071
  for (let i = 0; i < 16; i++)
    ctx.db
      .t('rec_views')
      .insert({ userId: uid('ST001'), recordingId: 'rec_' + (i % 4), ts: Date.now(), download: i < 4 });
  ctx.db
    .t('rec_views')
    .insert({ userId: uid('ST002'), recordingId: 'rec_0', ts: Date.now(), download: false });
  r = (await A('/api/v1/b9/secure/replay-concentration')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].views === 16 &&
      r.rows[0].recordings === 4 &&
      r.rows[0].downloadPct === 25,
    'B9-071 16 views of 4 recordings, 4 downloads: ' + JSON.stringify(r.rows),
  );
  // B9-072
  for (let i = 0; i < 30; i++) K('b9.test.dom', 'ADM001');
  for (let i = 0; i < 10; i++) K('b9.test.dom', 'TR001');
  r = (await A('/api/v1/b9/secure/actor-dominance?last=60')).j;
  ok(
    rowOf(r.rows, 'role', 'trainer').events === 10 &&
      rowOf(r.rows, 'role', 'admin').events >= 30 &&
      Math.abs(r.rows.reduce((a, x) => a + x.sharePct, 0) - 100) < 0.3,
    'B9-072 all 10 trainer events and 30+ admin events in the last 60, shares sum to 100: ' +
      JSON.stringify(r.rows),
  );
  // B9-073
  K('b9.role.changed', 'ADM001');
  K('b9.role.changed', 'ADM001');
  K('b9.plain', 'ADM001');
  r = (await A('/api/v1/b9/secure/permission-changes')).j;
  ok(
    rowOf(r.rows, 'type', 'b9.role.changed')?.count === 2 && !rowOf(r.rows, 'type', 'b9.plain'),
    'B9-073 two role events counted, a plain event ignored: ' +
      JSON.stringify(r.rows.map(x => [x.type, x.count])),
  );
  // B9-074
  const L1 = mkLive(ctx, { students: ['ST010'], title: 'Room one' }),
    L2 = mkLive(ctx, { students: ['ST010'], title: 'Room two' });
  r = (await A('/api/v1/b9/secure/concurrent-memberships')).j;
  const cm = rowOf(r.rows, 'name', ctx.kit.userName(uid('ST010')));
  ok(
    cm && cm.sessions === 2 && /Room one/.test(cm.titles) && /Room two/.test(cm.titles),
    'B9-074 ST010 holds seats in two live rooms: ' + JSON.stringify(r.rows.map(x => [x.name, x.sessions])),
  );
  // B9-075
  K('moderation.mute', 'ST003');
  K('chat.message', 'ST003');
  K('moderation.mute', 'TR001');
  r = (await A('/api/v1/b9/secure/student-staff-actions')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].type === 'moderation.mute' &&
      r.rows[0].actor === ctx.kit.userName(uid('ST003')),
    'B9-075 only the student’s staff-only action is listed: ' + JSON.stringify(r.rows),
  );
}
