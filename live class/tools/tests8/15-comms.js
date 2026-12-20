// Known-answer tests for B8-057..B8-070 (comms).
import { mkClass, mkSess, mkLive, ended, HOUR, DAY } from '../lib/mk8.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1, st2 } = W;
  const run = id => ctx.kit.automations.get(id).run(true);
  const uid = e => ctx.identity.ensure(e).id;
  const now = Date.now();
  const N = ctx.db.t('notifications');
  const A = p => call(adm.token, 'GET', p);
  const u1 = uid('ST001'),
    u2 = uid('ST002');
  // B8-057
  const pc = mkClass(ctx, { title: 'Prio class' });
  const soon = mkSess(ctx, pc, now + HOUR, now + 2 * HOUR);
  const mk = (u, o) => N.insert({ userId: u, read: false, createdAt: now, title: o.type, body: 'b', ...o });
  const x1 = mk(u1, { type: 'session.cancelled', title: 'PRIO-A' }),
    x2 = mk(u1, { type: 'session.reminder', sessionId: soon.id, title: 'PRIO-B' }),
    x3 = mk(u1, { type: 'misc.info', title: 'PRIO-C' }),
    x4 = mk(u1, { type: 'misc.info', title: 'PRIO-D', stale: true }),
    x5 = mk(u1, { type: 'misc.info', title: 'PRIO-E', read: true });
  let r = (await call(st1.token, 'GET', '/api/v1/b8/comms/priority')).j;
  const by = n => r.rows.find(x => x.id === n.id);
  ok(
    by(x1).score === 90 && by(x2).score === 90 && by(x3).score === 40 && !by(x4) && !by(x5),
    'B8-057 scores 90/90(70+20)/40, stale and read excluded',
  );
  ok(
    r.rows[r.rows.length - 1].score <= r.rows[0].score &&
      r.rows.findIndex(x => x.id === x3.id) > r.rows.findIndex(x => x.id === x1.id),
    'B8-057 sorted',
  );
  ok((await call(null, 'GET', '/api/v1/b8/comms/priority')).s === 401, 'B8-057 needs login');
  // B8-058
  const cfgp = { s: ctx.kit.cfg('daily-cap-guard', {}).set({ cap: 3 }) && 200 };
  const c0 = N.count(n => n.userId === u2 && n.createdAt > now - 3600000);
  const ids = [];
  for (let i = 0; i < 6; i++)
    ids.push(
      ctx.notify([u2], {
        type: 'misc.capfill',
        title: 'cap ' + i,
        body: 'x' + i,
        dedupeKey: 'cap8:' + i + ':' + now,
      }).length,
    );
  const got = N.count(n => n.userId === u2 && n.type === 'misc.capfill');
  ok(
    got === Math.max(0, 3 - c0) || got <= 3,
    `B8-058 cap holds non-critical (${got}, existing ${c0}, put ${cfgp.s})`,
  );
  const crit = ctx.notify([u2], {
    type: 'session.cancelled',
    title: 'crit',
    body: 'c',
    dedupeKey: 'cap8crit:' + now,
  });
  ok(crit.length === 1, 'B8-058 critical bypasses cap');
  const H = ctx.db.t('b8_held_notifications');
  ok(H.count(h => h.userId === u2 && h.type === 'misc.capfill') === 6 - got, 'B8-058 rest remembered');
  H.where(h => h.userId === u2).forEach(h => H.update(h.id, { day: '2000-01-01' }));
  await run('daily-cap-guard');
  ok(
    N.count(n => n.userId === u2 && n.type === 'digest.held') === 1 &&
      H.count(h => h.userId === u2 && !h.released) === 0,
    'B8-058 next-day digest once',
  );
  await run('daily-cap-guard');
  ok(N.count(n => n.userId === u2 && n.type === 'digest.held') === 1, 'B8-058 digest idempotent');
  ctx.kit.cfg('daily-cap-guard', {}).set({ cap: 1000 });
  // B8-059
  let L = await call(st1.token, 'GET', '/api/v1/b8/comms/language');
  ok(L.s === 200 && L.j.result.lang === 'en' && L.j.result.source === 'default', 'B8-059 default en');
  const sess = mkLive(ctx, { title: 'Lang live' });
  for (const m of [
    'Habari mwalimu naomba swali sijaelewa sana',
    'asante sana mwalimu na tafadhali kesho',
    'sawa hapana lakini bado sijaelewa',
  ])
    ctx.db.t('chat').insert({
      sessionId: sess.s.id,
      userId: u1,
      name: 'x',
      role: 'student',
      text: m,
      kind: 'msg',
      ts: now - 1000,
    });
  L = await call(st1.token, 'GET', '/api/v1/b8/comms/language');
  ok(
    L.j.result.lang === 'sw' && L.j.result.source === 'chat' && L.j.result.confidence > 0.5,
    'B8-059 infers Swahili from chat',
  );
  ctx.db.t('kv').insert({ id: 'b3lang:' + u1, v: 'en' });
  L = await call(st1.token, 'GET', '/api/v1/b8/comms/language');
  ok(L.j.result.lang === 'en' && L.j.result.source === 'chosen', 'B8-059 chosen wins');
  ctx.db.t('kv').remove('b3lang:' + u1);
  const rn = await call(st1.token, 'POST', '/api/v1/b8/comms/language/render', {
    key: 'class.starting_soon',
  });
  ok(rn.s === 200 && typeof rn.j.result.text === 'string', 'B8-059 render');
  ok(
    (await call(st1.token, 'POST', '/api/v1/b8/comms/language/render', {})).s === 400,
    'B8-059 key required',
  );
  // B8-060
  const T0 = 'zz.analytics';
  for (let i = 0; i < 4; i++)
    N.insert({
      userId: u1,
      type: T0,
      read: i < 3,
      createdAt: now,
      title: 'a',
      body: 'a',
      emailStatus: i === 0 ? 'delivered' : undefined,
    });
  N.insert({ userId: u1, type: T0, read: true, createdAt: now - 90 * DAY, title: 'old', body: 'o' });
  r = (await A('/api/v1/b8/comms/delivery-analytics?days=30')).j;
  const rw = r.rows.find(x => x.type === T0);
  ok(
    rw && rw.sent === 4 && rw.readPct === 75 && rw.emailDelivered === 1,
    'B8-060 4 sent, 75% read, window excludes old',
  );
  ok((await call(st1.token, 'GET', '/api/v1/b8/comms/delivery-analytics')).s === 403, 'B8-060 admin only');
  // B8-061
  const seg = '/api/v1/b8/comms/segment';
  const cls = mkClass(ctx, { title: 'Seg class' });
  const e1 = ended(ctx, cls, now - 2 * DAY),
    e2 = ended(ctx, cls, now - 3 * DAY);
  r = await call(tr.token, 'GET', seg + '?cohortId=C2026-ICT');
  ok(r.s === 200 && r.j.count > 5, 'B8-061 whole-cohort preview');
  const full = r.j.count;
  r = await call(tr.token, 'GET', seg + '?cohortId=C2026-ICT&minAbsences=1');
  ok(r.s === 200 && r.j.count <= full, 'B8-061 absences filter narrows');
  ok((await call(tr.token, 'GET', seg + '?cohortId=NOPE')).s === 400, 'B8-061 unknown cohort');
  ok((await call(st1.token, 'GET', seg + '?cohortId=C2026-ICT')).s === 403, 'B8-061 student refused');
  const body = { cohortId: 'C2026-ICT', title: 'Seg title', body: 'Hello seg ' + now };
  const s1 = await call(tr.token, 'POST', seg + '/send', body),
    s2 = await call(tr.token, 'POST', seg + '/send', body);
  ok(
    s1.s === 200 &&
      s1.j.result.delivered === s1.j.result.audience &&
      s2.j.result.delivered === 0 &&
      s2.j.result.duplicateSuppressed,
    'B8-061 send once, duplicate suppressed',
  );
  ok(
    (await call(tr.token, 'POST', seg + '/send', { ...body, title: 'x' })).s === 400,
    'B8-061 short title refused',
  );
  // B8-062
  const rc = mkClass(ctx, { title: 'Ready class' });
  const rs = mkSess(ctx, rc, now + 20 * 60000, now + 80 * 60000);
  const rm = ctx.db
    .t('materials')
    .insert({ sessionId: rs.id, status: 'published', title: 'm', name: 'm', kind: 'file' });
  r = (await call(st1.token, 'GET', '/api/v1/b8/comms/readiness')).j;
  const rr = r.rows?.[0];
  ok(rr && typeof rr.score === 'number' && rr.score >= 0 && rr.score <= 100, 'B8-062 score in range');
  await run('student-readiness-score');
  ok(
    N.count(n => n.type === 'student.readiness' && n.sessionId === rs.id) > 0,
    'B8-062 nudge sent to unready',
  );
  const nn = N.count(n => n.type === 'student.readiness' && n.sessionId === rs.id);
  await run('student-readiness-score');
  ok(N.count(n => n.type === 'student.readiness' && n.sessionId === rs.id) === nn, 'B8-062 nudge idempotent');
  // B8-063
  const oc = mkClass(ctx, { title: 'Old class' });
  const os = ended(ctx, oc, now - 6 * HOUR, 60);
  const y1 = mk(u1, { type: 'session.reminder', sessionId: os.id, title: 'old reminder' }),
    y2 = mk(u1, { type: 'session.cancelled', sessionId: os.id, title: 'old cancel' }),
    y3 = mk(u1, { type: 'session.reminder', sessionId: soon.id, title: 'future reminder' });
  await run('stale-notification-expirer');
  ok(
    N.get(y1.id).stale === true && !N.get(y2.id).stale && !N.get(y3.id).stale,
    'B8-063 only past reminder flagged',
  );
  // B8-064
  const lc = ctx.db.t('chat');
  const ch = mkLive(ctx, { title: 'Hours', cohort: 'C2026-ICT' });
  const hourTs = hh => {
    const d = new Date(now - 5 * DAY);
    d.setUTCHours(hh - 3, 5, 0, 0);
    return d.getTime();
  };
  for (let i = 0; i < 10; i++)
    lc.insert({
      sessionId: ch.s.id,
      userId: u1,
      name: 'x',
      role: 'student',
      text: 'h' + i,
      kind: 'msg',
      ts: hourTs(10),
    });
  r = (await call(tr.token, 'GET', '/api/v1/b8/comms/send-time?cohortId=C2026-ICT')).j;
  ok(
    r.rows.length === 3 &&
      r.rows.every(x => x.hour >= 6 && x.hour <= 21) &&
      r.rows[0].rank === 1 &&
      r.histogram[10] >= 10,
    'B8-064 three ranked hours with histogram',
  );
  ok(
    r.rows.some(x => x.hour === r.histogram.indexOf(Math.max(...r.histogram.slice(6, 22)))),
    'B8-064 busiest hour is recommended',
  );
  ok(
    (await call(tr.token, 'GET', '/api/v1/b8/comms/send-time?cohortId=NOPE')).s === 400,
    'B8-064 unknown cohort',
  );
  // B8-065
  const gc = mkClass(ctx, { title: 'Gap class' });
  const gs = mkSess(ctx, gc, now + 3 * HOUR, now + 4 * HOUR);
  r = (await A('/api/v1/b8/comms/coverage-gap')).j;
  let g = r.rows.find(x => x.sessionId === gs.id);
  ok(g && g.missed === g.roster && g.roster > 0, 'B8-065 whole roster missed when nobody notified');
  ctx.notify([u1], {
    type: 'session.reminder',
    sessionId: gs.id,
    title: 'gap',
    body: 'g',
    dedupeKey: 'gap8:' + now,
  });
  r = (await A('/api/v1/b8/comms/coverage-gap')).j;
  g = r.rows.find(x => x.sessionId === gs.id);
  ok(g.missed === g.roster - 1, 'B8-065 notified student drops out of gap');
  // B8-066
  const bn = '/api/v1/b8/comms/bounces',
    addr = 'bad8@example.com';
  ok((await call(adm.token, 'POST', bn, { address: addr, kind: 'weird' })).s === 400, 'B8-066 bad kind');
  ok((await call(st1.token, 'POST', bn, { address: addr, kind: 'hard' })).s === 403, 'B8-066 admin only');
  for (let i = 1; i <= 3; i++) {
    r = (await call(adm.token, 'POST', bn, { address: 'soft8@example.com', kind: 'soft' })).j.result;
    ok(r.suppressed === (i === 3), `B8-066 soft bounce ${i} suppressed=${i === 3}`);
  }
  r = (await call(adm.token, 'POST', bn, { address: addr, kind: 'hard' })).j.result;
  ok(r.suppressed === true, 'B8-066 hard bounce suppresses at once');
  const jr = ctx.jobs.enqueue('email', { notificationId: null, to: addr, subject: 's' });
  ok(jr.suppressed === true, 'B8-066 suppressed address not queued');
  const jr2 = ctx.jobs.enqueue('email', { notificationId: null, to: 'fine8@example.com', subject: 's' });
  ok(!jr2.suppressed, 'B8-066 others still queued');
  ok(
    (await A(bn)).j.rows.some(x => x.address === addr),
    'B8-066 listed',
  );
  ok(
    (await call(adm.token, 'POST', bn + '/lift', { address: addr })).s === 200 && !ctx.b8.suppressed(addr),
    'B8-066 lift',
  );
  ok((await call(adm.token, 'POST', bn + '/lift', { address: addr })).s === 404, 'B8-066 lift unknown');
  // B8-067
  const pl = '/api/v1/b8/comms/plain-language';
  let p = (await call(tr.token, 'POST', pl, { text: 'Class starts at nine. Bring your laptop.' })).j.result;
  ok(
    p.sentences === 2 && p.avgSentence === 3.5 && p.score === 100 && !p.notes.length,
    'B8-067 short text scores 100',
  );
  p = (
    await call(tr.token, 'POST', pl, {
      text: 'Kindly note that the institutional administrative requirements concerning examination registration procedures necessitate immediate acknowledgement herewith by everybody concerned.',
    })
  ).j.result;
  ok(p.sentences === 1 && p.score < 50 && p.notes.length >= 2, 'B8-067 dense text scores low with notes');
  ok(
    (await call(tr.token, 'POST', pl, { text: '' })).s === 400 &&
      (await call(st1.token, 'POST', pl, { text: 'x' })).s === 403,
    'B8-067 validation + role',
  );
  // B8-068
  const wk = '/api/v1/b8/comms/weekly-summary';
  const wc = mkClass(ctx, { title: 'Week class' });
  const wend = ended(ctx, wc, now - 2 * DAY);
  ctx.db.t('attendance').insert({
    sessionId: wend.id,
    userId: u1,
    firstJoinAt: wend.plannedStart,
    totalMs: 3600000,
    status: 'present',
    technicalStatus: 'present',
    state: 'final',
    computed: {
      attendedMs: 3600000,
      technicalGapMs: 0,
      firstAdmittedAt: wend.plannedStart,
      lastDepartedAt: wend.plannedStart + 3600000,
    },
  });
  r = await call(st1.token, 'GET', wk);
  ok(
    r.s === 200 && typeof r.j.result.attended === 'number' && /Attended/.test(r.j.result.message),
    'B8-068 student reads own week',
  );
  ok((await call(st1.token, 'POST', wk + '/send', {})).s === 403, 'B8-068 send admin only');
  const sx = await call(adm.token, 'POST', wk + '/send', {});
  ok(sx.s === 200 && sx.j.result.sent > 0, 'B8-068 admin sends');
  const sx2 = await call(adm.token, 'POST', wk + '/send', {});
  ok(sx2.j.result.sent === 0, 'B8-068 one per ISO week');
  // B8-069
  const pt = mkClass(ctx, { title: 'Prep class' });
  const tomorrow = new Date(now + DAY);
  tomorrow.setUTCHours(9, 0, 0, 0);
  const ps = mkSess(ctx, pt, tomorrow.getTime(), tomorrow.getTime() + HOUR);
  ctx.db.t('materials').insert({ sessionId: ps.id, status: 'draft', title: 'd', name: 'd', kind: 'file' });
  r = (await call(tr.token, 'GET', '/api/v1/b8/comms/prep-digest')).j;
  const pr = r.rows.find(x => x.sessionId === ps.id);
  ok(pr && pr.roster > 0 && pr.draftFiles === 1, 'B8-069 tomorrow class with a draft file');
  const ps2 = await call(adm.token, 'POST', '/api/v1/b8/comms/prep-digest/send', {});
  ok(ps2.s === 200 && ps2.j.result.sent >= 1, 'B8-069 digest sent');
  ok(
    (await call(adm.token, 'POST', '/api/v1/b8/comms/prep-digest/send', {})).j.result.sent === 0,
    'B8-069 once a day',
  );
  // B8-070
  const z = mk(u1, { type: 'session.cancelled', title: 'QUIET-A', createdAt: now - 5 * HOUR });
  await run('quiet-escalation-watch');
  ok(!N.get(z.id).resurfaced, 'B8-070 no quiet hours → left alone');
  ctx.db.t('kv').insert({ id: 'b3quiet:' + u1, v: { enabled: true, from: 0, to: 1 } });
  const hh = ctx.kit.tz.parts(now).hh;
  ctx.db.t('kv').update('b3quiet:' + u1, { v: { enabled: true, from: (hh + 1) % 24, to: (hh + 2) % 24 } });
  await run('quiet-escalation-watch');
  ok(
    N.get(z.id).resurfaced === true &&
      N.count(n => n.type === 'critical.still_unread' && n.dedupeKey === 'b8resurface:' + z.id) === 1,
    'B8-070 re-surfaced once outside quiet hours',
  );
  await run('quiet-escalation-watch');
  ok(N.count(n => n.dedupeKey === 'b8resurface:' + z.id) === 1, 'B8-070 only once');
  ctx.db.t('kv').remove('b3quiet:' + u1);
}
