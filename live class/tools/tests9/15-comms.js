// Known-answer tests for B9-049..B9-056 (notifications).
import { isolate, rowOf } from '../lib/iso9.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr } = W;
  isolate(ctx);
  const A = p => call(adm.token, 'GET', p);
  const uid = e => ctx.identity.ensure(e).id;
  const N = (e, type, o = {}) =>
    ctx.db.t('notifications').insert({
      userId: uid(e),
      type,
      title: o.title || 'T ' + type,
      body: o.body || 'body',
      read: !!o.read,
      createdAt: o.at || Date.now(),
      ...(o.x || {}),
    });
  // B9-049
  for (let i = 0; i < 6; i++) N('ST001', 'x.a');
  for (let i = 0; i < 2; i++) N('ST001', 'x.b');
  let r = (await A('/api/v1/b9/comms/volume')).j;
  const xa = rowOf(r.rows, 'type', 'x.a');
  ok(
    xa.total === 6 &&
      xa.peakCount === 6 &&
      xa.perDay === 0.4 &&
      xa.burstRatio === 14 &&
      rowOf(r.rows, 'type', 'x.b').total === 2,
    'B9-049 6 notices in one day over 14 days → mean 0.4, peak ÷ mean 14: ' + JSON.stringify(xa),
  );
  ok(
    (await call(tr.token, 'GET', '/api/v1/b9/comms/volume')).s === 403,
    'B9-049 trainer refused (admin only)',
  );
  // B9-050
  isolate(ctx);
  for (let i = 0; i < 25; i++) N('ST001', 'smart.a', { at: Date.now() - (i + 3) * 86400000 });
  for (let i = 0; i < 5; i++) N('ST002', 'smart.a');
  r = (await A('/api/v1/b9/comms/unread-backlog')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].unread === 25 &&
      r.rows[0].oldestDays === 27 &&
      r.rows[0].topType === 'smart.a',
    'B9-050 only the person with 25 unread, oldest 27 days: ' + JSON.stringify(r.rows),
  );
  // B9-051
  isolate(ctx);
  ctx.db.t('notif_prefs').insert({ userId: uid('ST001'), email: false, muted: ['smart.x'] });
  ctx.db
    .t('notif_prefs')
    .insert({ userId: uid('ST002'), email: false, muted: ['smart.x', 'session.cancelled'] });
  ctx.db.t('notif_prefs').insert({ userId: uid('ST003'), email: true, muted: [] });
  r = (await A('/api/v1/b9/comms/mute-coverage')).j;
  ok(
    r.emailOff === 2 &&
      r.withMutes === 2 &&
      r.people === 3 &&
      rowOf(r.rows, 'type', 'smart.x').people === 2 &&
      rowOf(r.rows, 'type', 'session.cancelled').mandatory.startsWith('yes'),
    'B9-051 2 with e-mail off, smart.x muted by 2, cancellations marked mandatory: ' + JSON.stringify(r),
  );
  // B9-052
  isolate(ctx);
  for (let i = 0; i < 5; i++)
    N('ST001', 'sched.reminder', { title: 'Class soon', at: Date.now() - i * 60000 });
  for (let i = 0; i < 3; i++) N('ST002', 'sched.reminder', { title: 'Class soon' });
  r = (await A('/api/v1/b9/comms/same-title-burst')).j;
  ok(
    r.rows.length === 1 && r.rows[0].count === 5 && r.rows[0].title === 'Class soon',
    'B9-052 5 in 5 minutes flagged, 3 not: ' + JSON.stringify(r.rows),
  );
  // B9-053
  isolate(ctx);
  N('ST001', 'smart.alert');
  for (let i = 0; i < 3; i++) N('ADM001', 'smart.alert');
  N('ST001', 'general');
  r = (await A('/api/v1/b9/comms/audience-mix')).j;
  ok(
    rowOf(r.rows, 'type', 'smart.alert').studentPct === 25 &&
      rowOf(r.rows, 'type', 'smart.alert').adminPct === 75 &&
      rowOf(r.rows, 'type', 'smart.alert').flag === 'staff type reaches students' &&
      rowOf(r.rows, 'type', 'general').flag === '',
    'B9-053 25% of a staff-only type reached a student: ' + JSON.stringify(r.rows),
  );
  // B9-054
  isolate(ctx);
  const mk = await import('../lib/mk8.js');
  const c = mk.mkClass(ctx, { title: 'Noisy' });
  const sa = mk.ended(ctx, c, Date.now() - 86400000),
    sb = mk.ended(ctx, c, Date.now() - 2 * 86400000);
  for (let i = 0; i < 12; i++)
    N(['ST001', 'ST002', 'ST003'][i % 3], i % 2 ? 'a.b' : 'c.d', { x: { sessionId: sa.id } });
  for (const e of ['ST001', 'ST002']) N(e, 'a.b', { x: { sessionId: sb.id } });
  r = (await A('/api/v1/b9/comms/noisy-classes')).j;
  ok(
    r.rows.length === 2 &&
      r.rows[0].notifications === 12 &&
      r.rows[0].perPerson === 4 &&
      r.rows[1].perPerson === 1,
    'B9-054 12 notices to 3 people (4 each) ranks above 2 to 2: ' + JSON.stringify(r.rows),
  );
  // B9-055
  isolate(ctx);
  N('ST001', 'sched.moved', { body: 'Hello undefined, class moved' });
  N('ST002', 'sched.moved', { body: 'Hi {{name}}' });
  N('ST003', 'sched.moved', { body: 'Hi Sam' });
  r = (await A('/api/v1/b9/comms/template-leaks')).j;
  ok(
    r.rows.length === 1 && r.rows[0].leaks === 2 && r.rows[0].type === 'sched.moved',
    'B9-055 two of three messages leak: ' + JSON.stringify(r.rows),
  );
  // B9-056
  isolate(ctx);
  N('ST001', 'm.a', { x: { emailStatus: 'queued' }, at: Date.now() - 90 * 60000 });
  N('ST002', 'm.a', { x: { emailStatus: 'queued' } });
  for (let i = 0; i < 3; i++) N('ST003', 'm.a', { x: { emailStatus: 'delivered' } });
  N('ST004', 'm.a', { x: { emailStatus: 'failed' } });
  r = (await A('/api/v1/b9/comms/email-health')).j;
  ok(
    rowOf(r.rows, 'state', 'queued').count === 2 &&
      rowOf(r.rows, 'state', 'delivered').sharePct === 50 &&
      r.oldestQueuedMin >= 89 &&
      r.oldestQueuedMin <= 91,
    'B9-056 2 queued, 3 of 6 delivered, oldest queued about 90 min: ' + JSON.stringify(r),
  );
}
