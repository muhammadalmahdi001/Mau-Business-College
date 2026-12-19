import { makeLive } from '../lib/seed.js';
export default async function (T, W) {
  const { ctx, call, ok } = T;
  const { tr, st1, st2, adm, U } = W;
  const live = makeLive(ctx);
  const sid = live.session.id;
  let r = await call(st1.token, 'PUT', '/api/v1/b3/i18n/me', { lang: 'sw' });
  ok(r.s === 200, 'set sw');
  r = await call(st1.token, 'GET', '/api/v1/b3/i18n/me');
  ok(
    r.j.lang === 'sw' &&
      r.j.strings['status.late'] === 'Amechelewa' &&
      r.j.strings['common.run'] === 'Endesha',
    'swahili strings',
  );
  r = await call(null, 'GET', '/api/v1/b3/i18n/xx');
  ok(r.s === 404, 'unknown language');
  r = await call(st2.token, 'GET', '/api/v1/b3/i18n/me');
  ok(r.j.lang === 'en', 'default english per-user');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/announcements`, {
    text: 'Hand in now',
    afterMin: 0,
  });
  ok(r.s === 201, 'schedule announcement');
  const id = r.j.id;
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/announcements`, {
    text: 'Later',
    afterMin: 30,
  });
  const later = r.j.id;
  await ctx.kit.automations.get('announcement-scheduler').run(true);
  ok(
    ctx.db.t('chat').find(m => m.sessionId === sid && m.kind === 'announce' && m.text === 'Hand in now'),
    'announcement posted by scheduler',
  );
  ok(
    ctx.db.t('b3_sched_ann').get(id).status === 'posted' &&
      ctx.db.t('b3_sched_ann').get(later).status === 'queued',
    'only due one posted',
  );
  r = await call(tr.token, 'DELETE', `/api/v1/sessions/${sid}/b3/announcements/${later}`);
  ok(r.s === 200, 'cancel queued');
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b3/announcements`, { text: 'x', afterMin: 1 });
  ok(r.s === 403, 'student cannot schedule');
  // quiet hours: window covering now
  const hh = ctx.kit.tz.parts(Date.now()).hh;
  r = await call(st1.token, 'PUT', '/api/v1/b3/quiet-hours', { from: hh, to: (hh + 2) % 24, enabled: true });
  ok(r.s === 200, 'set quiet window');
  const before = ctx.db.t('jobs').all().length;
  const ids = ctx.notify([U('ST001').id], { type: 'x.info', title: 'Hello', body: 'b', dedupeKey: 'q1' });
  const job = ctx.db
    .t('jobs')
    .all()
    .slice(before)
    .find(j => j.name === 'email');
  ok(job && job.runAt > Date.now() + 30 * 60000, 'email delayed into the future during quiet hours');
  ok(ctx.db.t('notifications').get(ids[0]).emailHeldUntil > Date.now(), 'notification marked held');
  const b2 = ctx.db.t('jobs').all().length;
  ctx.notify([U('ST001').id], { type: 'session.cancelled', title: 'Cancelled', body: 'b', dedupeKey: 'q2' });
  const j2 = ctx.db
    .t('jobs')
    .all()
    .slice(b2)
    .find(j => j.name === 'email');
  ok(j2 && j2.runAt <= Date.now() + 5000, 'mandatory notice bypasses quiet hours');
  r = await call(st1.token, 'PUT', '/api/v1/b3/quiet-hours', { from: 5, to: 5 });
  ok(r.s === 400, 'from=to rejected');
  await call(st1.token, 'PUT', '/api/v1/b3/quiet-hours', { from: 1, to: 2, enabled: false });
  // digest
  r = await call(st2.token, 'PUT', '/api/v1/b3/digest', { enabled: true });
  ok(r.s === 200, 'digest on');
  const b3 = ctx.db.t('jobs').all().length;
  const nid = ctx.notify([U('ST002').id], { type: 'x.info', title: 'Item A', body: 'a', dedupeKey: 'd1' })[0];
  ctx.notify([U('ST002').id], { type: 'session.cancelled', title: 'Cancelled', body: 'c', dedupeKey: 'd2' });
  const emails = ctx.db
    .t('jobs')
    .all()
    .slice(b3)
    .filter(j => j.name === 'email');
  ok(
    emails.length === 1 && ctx.db.t('notifications').get(nid).emailStatus === 'digested',
    'non-mandatory digested, mandatory emailed: ' + emails.length,
  );
  r = await call(st2.token, 'GET', '/api/v1/b3/digest');
  ok(r.j.enabled && r.j.pendingItems === 1, 'digest pending count');
  await ctx.kit.automations.get('notification-digest-batcher').run(true);
  const hour = ctx.kit.tz.parts(Date.now()).hh;
  if (hour >= 7) {
    ok(ctx.db.t('notifications').get(nid).digestedAt, 'digest sent after 07:00');
    ok(
      ctx.db.t('notifications').find(n => n.userId === U('ST002').id && n.type === 'digest.daily'),
      'digest notification created',
    );
  } else ok(!ctx.db.t('notifications').get(nid).digestedAt, 'digest held before 07:00');
  // data cost arithmetic
  r = await call(
    st1.token,
    'GET',
    '/api/v1/b3/data-cost?minutes=60&participants=5&videoSenders=2&tier=fair&ksPerGb=100',
  );
  ok(
    r.s === 200 &&
      r.j.downloadKbps === 4 * 32 + 2 * 250 &&
      Math.abs(r.j.downloadMB - 269) <= 1 &&
      r.j.uploadKbps === 4 * 32,
    'data cost arithmetic: ' + JSON.stringify([r.j.downloadKbps, r.j.downloadMB, r.j.uploadKbps]),
  );
  r = await call(
    st1.token,
    'GET',
    '/api/v1/b3/data-cost?minutes=60&participants=5&videoSenders=2&tier=poor&sendOwnVideo=true',
  );
  ok(r.j.downloadKbps === 4 * 32 && r.j.uploadKbps === 4 * 32, 'poor tier = audio only');
  r = await call(
    st1.token,
    'GET',
    '/api/v1/b3/data-cost?minutes=60&participants=30&videoSenders=2&tier=fair',
  );
  ok(r.s === 400, 'participants above 21 rejected');
  // captions
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/captions/line`, {
    text: 'Welcome everyone',
    lang: 'en',
  });
  ok(r.s === 200, 'caption line');
  await new Promise(x => setTimeout(x, 120));
  await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/captions/line`, {
    text: 'Today we cover networks',
  });
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b3/captions/line`, { text: 'hack' });
  ok(r.s === 403, 'student cannot caption');
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b3/captions/recent`);
  ok(r.j.lines.length === 2 && r.j.lines[0].text === 'Today we cover networks', 'student reads captions');
  const rec = ctx.db.t('recordings').insert({ sessionId: sid, state: 'complete' });
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/captions/compile`, {
    recordingId: rec.id,
    lang: 'en',
  });
  ok(r.s === 200 && r.j.cues === 2, 'compile vtt cues');
  const cap = ctx.db.t('captions').find(c => c.recordingId === rec.id);
  ok(
    cap && cap.cues[0].end > cap.cues[0].start && cap.cues[0].end <= cap.cues[0].start + 6,
    'cue timing valid',
  );
  ctx.db.t('captions').update(cap.id, { source: 'upload' });
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/captions/compile`, {
    recordingId: rec.id,
    lang: 'en',
  });
  ok(r.s === 409, 'uploaded track not overwritten');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b3/captions/compile`, {
    recordingId: rec.id,
    lang: 'sw',
  });
  ok(r.s === 409 && r.j.error === 'no_live_caption_lines', 'no lines in other language');
}
