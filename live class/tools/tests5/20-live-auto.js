// Targeted tests for the live-class features B5-015..029, B5-086 and the autonomous services that act on live classes.
import { makeLive } from '../lib/seed.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { tr, adm, st1, st2, U } = W;
  const L = makeLive(ctx, ['ST001', 'ST002', 'ST003']);
  const sid = L.session.id;
  const u1 = U('ST001'),
    u2 = U('ST002');
  const base = `/api/v1/sessions/${sid}`;
  const auto = id => ctx.kit.automations.get(id);
  const cfg = (id, v) => ctx.kit.cfg(id, {}).set(v);
  const alerts = k =>
    ctx.db
      .t('b3_alerts')
      .all()
      .filter(a => a.kind === k);
  const notes = (type, uid) =>
    ctx.db
      .t('notifications')
      .all()
      .filter(n => n.type === type && (!uid || n.userId === uid));
  // B5-015 quorum
  const roster = ctx.kit.rosterOf(L.session).filter(u => ctx.db.t('users').get(u).role === 'student').length;
  const q = (await call(tr.token, 'GET', `${base}/b5/quorum?th=60`)).j;
  ok(
    q.roster === roster &&
      q.active === 3 &&
      Math.abs(q.pct - Math.round((1000 * 3) / roster) / 10) < 0.11 &&
      q.met === (100 * 3) / roster >= 60,
    `B5-015 quorum 3/${roster}`,
  );
  ok((await call(st1.token, 'GET', `${base}/b5/quorum`)).s === 403, 'B5-015 students refused');
  // B5-016 join curve: joined 15 min ago, class started 20 min ago → joined by +10 not by +5
  const jc = (await call(tr.token, 'GET', `${base}/b5/join-curve`)).j;
  ok(
    jc.joinedEver === 3 && jc.rows.find(r => r.atMin === 5).joined === 3,
    'B5-016 three joined by minute 5 (admitted 5 minutes after start)',
  );
  // B5-031 poll cadence nudge
  cfg('poll-cadence-nudge', { limitMin: 5, minStudents: 3 });
  await auto('poll-cadence-nudge').run(true);
  const pc1 = notes('b5.poll_cadence').length;
  await auto('poll-cadence-nudge').run(true);
  ok(pc1 >= 1 && notes('b5.poll_cadence').length === pc1, 'B5-031 lead nudged once per slot');
  const cad = (await call(tr.token, 'GET', `${base}/b5/poll-cadence?limit=5`)).j;
  ok(cad.due === true && cad.minutesSince >= 19, 'B5-017 advises a poll after 20 minutes without one');
  ok((await call(st1.token, 'GET', `${base}/b5/poll-cadence`)).s === 403, 'B5-017 students refused');
  // B5-018 hand backlog
  const hq = ctx.sstate(sid, 'hands', { queue: [] });
  hq.queue.push(
    { userId: u1.id, name: u1.name, ts: Date.now() - 5 * 60000 },
    { userId: u2.id, name: u2.name, ts: Date.now() - 60000 },
  );
  const hb = (await call(tr.token, 'GET', `${base}/b5/hand-backlog?limit=3`)).j;
  ok(
    hb.waiting === 2 && hb.overLimit === 1 && hb.oldestMin >= 4.9 && hb.oldestMin <= 5.1,
    'B5-018 oldest wait 5 min, one over the 3-minute limit',
  );
  // B5-044 stale-hand clearer: mark ST002 as no longer active, entry older limit untouched
  ctx.db
    .t('memberships')
    .all()
    .filter(m => m.sessionId === sid && m.userId === u2.id)
    .forEach(m => ctx.db.t('memberships').update(m.id, { state: 'disconnected' }));
  const cl = await auto('stale-hand-clearer').run(true);
  ok(
    cl.cleared >= 1 &&
      ctx.sstate(sid, 'hands', {}).queue.length === 1 &&
      ctx.sstate(sid, 'hands', {}).queue[0].userId === u1.id,
    'B5-044 hand of departed student removed, other kept',
  );
  ctx.db
    .t('memberships')
    .all()
    .filter(m => m.sessionId === sid && m.userId === u2.id)
    .forEach(m => ctx.db.t('memberships').update(m.id, { state: 'active' }));
  // B5-021 staff ratio
  const sr = (await call(tr.token, 'GET', `${base}/b5/staff-ratio?limit=2`)).j;
  ok(
    sr.students === 3 && sr.staff === 1 && sr.ratio === 3 && sr.extraStaffNeeded === 1,
    'B5-021 3 students per 1 staff, limit 2 → 1 more staff',
  );
  // B5-025 headroom
  const hr = (await call(tr.token, 'GET', `${base}/b5/headroom`)).j;
  ok(hr.max === 21 && hr.active === 4 && hr.seatsLeft === 17, 'B5-025 21 seats, 4 active');
  // B5-019 screen-share ledger
  const ss1 = await call(tr.token, 'POST', `${base}/screenshare/start`, {});
  ok(ss1.s === 200, 'screenshare start ok (' + ss1.s + ')');
  const sp = await call(tr.token, 'POST', `${base}/screenshare/stop`, {});
  ok(sp.s === 200, 'screenshare stop ok');
  const led = (await call(tr.token, 'GET', `${base}/b5/share-ledger`)).j;
  ok(
    led.rows.length === 1 && !led.rows[0].open && led.rows[0].stoppedBy === 'self',
    'B5-019 one closed ledger row stopped by the sharer',
  );
  // B5-045 stale screenshare releaser: share held by a student who is not a member
  const sh = ctx.sstate(sid, 'screenshare', { by: null, since: null });
  sh.by = U('ST004').id;
  sh.since = Date.now() - 600000;
  ctx.db.t('b5_share_ledger').insert({
    sessionId: sid,
    userId: U('ST004').id,
    startedAt: Date.now() - 600000,
    endedAt: null,
    stoppedBy: null,
  });
  const rel = await auto('stale-screenshare-releaser').run(true);
  ok(
    rel.released >= 1 &&
      !ctx.sstate(sid, 'screenshare', {}).by &&
      ctx.db.t('b5_share_ledger').where(x => x.sessionId === sid && x.stoppedBy === 'system').length === 1,
    'B5-045 dead share released and ledger row closed by system',
  );
  // B5-020 question latency: student asks, trainer answers
  const ask = await call(st1.token, 'POST', `${base}/questions`, { text: 'What is a subnet mask?' });
  ok(ask.s === 200 || ask.s === 201, 'question asked (' + ask.s + ')');
  const qid = ask.j.question?.id || ask.j.id;
  ctx.db.t('questions').update(qid, { createdAt: Date.now() - 90000 });
  const ans = await call(tr.token, 'POST', `${base}/questions/${qid}/answer`, {
    answer: 'It splits network and host bits.',
  });
  ok(ans.s === 200, 'question answered (' + ans.s + ')');
  ok(
    (await call(tr.token, 'GET', `${base}/b5/poll-cadence?limit=5`)).j.due === false,
    'B5-017 an answered question resets the cadence clock',
  );
  const lat = (await call(tr.token, 'GET', `${base}/b5/answer-latency`)).j;
  ok(
    lat.answered === 1 && lat.medianSec >= 89 && lat.medianSec <= 92,
    `B5-020 latency ≈ 90 s (${lat.medianSec})`,
  );
  // B5-027 slow mode
  ok(
    (await call(tr.token, 'PUT', `${base}/b5/slow-mode`, { seconds: 30 })).j.seconds === 30,
    'B5-027 slow mode set',
  );
  const m1 = await call(st1.token, 'POST', `${base}/chat`, { text: 'first' });
  const m2 = await call(st1.token, 'POST', `${base}/chat`, { text: 'second' });
  ok(
    m1.s === 200 && m2.s === 429 && m2.j.retryAfterSec > 0 && m2.j.retryAfterSec <= 30,
    `B5-027 second message refused (${m1.s}/${m2.s})`,
  );
  const m3 = await call(tr.token, 'POST', `${base}/chat`, { text: 'staff a' }),
    m4 = await call(tr.token, 'POST', `${base}/chat`, { text: 'staff b' });
  ok(m3.s === 200 && m4.s === 200, 'B5-027 staff never limited');
  await call(tr.token, 'PUT', `${base}/b5/slow-mode`, { seconds: 0 });
  ok((await call(st1.token, 'POST', `${base}/chat`, { text: 'third' })).s === 200, 'B5-027 limit lifted');
  // B5-028 pulse
  const p1 = await call(st1.token, 'POST', `${base}/b5/pulse`, { kind: 'too_fast' }),
    p2 = await call(st1.token, 'POST', `${base}/b5/pulse`, { kind: 'ok' });
  ok(p1.s === 200 && p2.s === 429, 'B5-028 one pulse per minute');
  await call(st2.token, 'POST', `${base}/b5/pulse`, { kind: 'unclear' });
  const ps = (await call(tr.token, 'GET', `${base}/b5/pulse`)).j;
  ok(
    ps.responders === 2 && ps.counts.too_fast === 1 && ps.counts.unclear === 1,
    'B5-028 staff summary counts',
  );
  ok(
    (await call(tr.token, 'POST', `${base}/b5/pulse`, { kind: 'ok' })).s === 403,
    'B5-028 staff cannot pulse',
  );
  // B5-086 announcement receipts + B5-087 chaser
  const an = await call(tr.token, 'POST', `${base}/announce`, { text: 'Bring your laptops tomorrow' });
  ok(an.s === 200, 'announce ok (' + an.s + ')');
  const pend = (await call(st1.token, 'GET', `${base}/b5/announcement-pending`)).j;
  ok(pend.rows.length === 1, 'B5-086 student has one unconfirmed announcement');
  const mid = pend.rows[0].id;
  ok((await call(st1.token, 'POST', `${base}/b5/announcement-ack`, { messageId: mid })).s === 200, 'ack ok');
  await call(st1.token, 'POST', `${base}/b5/announcement-ack`, { messageId: mid });
  const rd = (await call(tr.token, 'GET', `${base}/b5/announcement-reads`)).j;
  ok(
    rd.rows[0].acked === 1 && rd.rows[0].active === 3,
    'B5-086 one receipt (double tap counted once) of 3 active',
  );
  ok(
    (await call(st1.token, 'GET', `${base}/b5/announcement-pending`)).j.rows.length === 0,
    'B5-086 confirmed announcement no longer pending',
  );
  ctx.db.t('chat').update(mid, { ts: Date.now() - 20 * 60000 });
  const ch1 = await auto('unread-announcement-chaser').run(true);
  const n1 = notes('b5.announcement_chase').length;
  const ch2 = await auto('unread-announcement-chaser').run(true);
  ok(
    n1 >= 2 &&
      notes('b5.announcement_chase').length === n1 &&
      notes('b5.announcement_chase', u1.id).length === 0,
    `B5-087 unconfirmed students chased once (${n1}), confirmed student not, rerun silent`,
  );
  // B5-030 quorum lost alert (roster must be ≥5 and active 3/roster < 40%)
  cfg('quorum-lost-alert', { minRoster: 3, belowPct: 90, afterMin: 10 });
  const a1 = await auto('quorum-lost-alert').run(true);
  const a2 = await auto('quorum-lost-alert').run(true);
  ok(
    alerts('quorum.lost').filter(a => a.sessionId === sid).length === 1,
    'B5-030 exactly one quorum alert for the class after two runs',
  );
  // B5-024 silent students: ST003 never interacted; ST001 chatted
  const sil = (await call(tr.token, 'GET', `${base}/b5/silent-now?min=5`)).j;
  ok(
    sil.rows.every(r => r.name !== u1.name),
    'B5-024 a student who chatted is not listed silent',
  );
  ok(sil.count >= 1, 'B5-024 at least one silent student listed');
  // B5-023 drop-off and B5-026 waiting times from synthetic events
  const t0 = L.session.actualStart;
  for (const [u, m] of [
    [u1.id, 3],
    [u2.id, 3],
    [u1.id, 12],
  ])
    ctx.db.t('mevents').insert({ sessionId: sid, userId: u, type: 'disconnected', ts: t0 + m * 60000 });
  const dp = (await call(tr.token, 'GET', `${base}/b5/dropoff`)).j;
  ok(
    dp.total === 3 && dp.peak === '0–5' && dp.rows[0].students === 2,
    'B5-023 peak slice 0–5 with 2 students',
  );
  ctx.db
    .t('mevents')
    .insert({ sessionId: sid, userId: u2.id, type: 'waiting_requested', ts: Date.now() - 120000 });
  ctx.db.t('mevents').insert({ sessionId: sid, userId: u2.id, type: 'admitted', ts: Date.now() - 60000 });
  const wt = (await call(tr.token, 'GET', `${base}/b5/wait-times`)).j;
  ok(wt.admitted === 1 && wt.medianSec === 60, 'B5-026 wait of 60 s measured');
  // B5-029 timeline and B5-052 energy and B5-057 contribution
  const tl = (await call(tr.token, 'GET', `${base}/b5/timeline`)).j;
  ok(
    tl.counts.announcement === 1 &&
      tl.counts.question === 1 &&
      tl.counts['screen share'] >= 1 &&
      tl.rows.every((r, i) => i === 0 || tl.rows[i - 1].ts <= r.ts),
    'B5-029 timeline merges kinds in time order',
  );
  const en = (await call(tr.token, 'GET', `${base}/b5/energy`)).j;
  ok(en.total >= 2, 'B5-052 energy counts student chat and question');
  const ct = (await call(tr.token, 'GET', `${base}/b5/contribution`)).j;
  ok(
    ct.rows.length === 1 && ct.rows[0].answered === 1 && ct.rows[0].announcements === 1,
    'B5-057 lead credited with the answer and the announcement',
  );
  // B5-056 agenda carry-over: previous ended session in the same class with one done and one open item
  const prev = ctx.db.t('sessions').insert({
    classId: L.cls.id,
    seq: 0,
    plannedStart: L.session.plannedStart - 7 * 86400000,
    plannedEnd: L.session.plannedStart - 7 * 86400000 + 3600000,
    actualStart: L.session.plannedStart - 7 * 86400000,
    actualEnd: L.session.plannedStart - 7 * 86400000 + 3600000,
    status: 'ended',
    substituteLeadId: null,
  });
  ctx
    .sstate(prev.id, 'agenda', { items: [], currentId: null })
    .items.push(
      { id: 'x1', title: 'Subnetting', minutes: 15, done: false },
      { id: 'x2', title: 'OSI recap', minutes: 10, done: true },
    );
  const cr = await call(tr.token, 'POST', `${base}/b5/agenda-carry`, {});
  ok(cr.s === 200 && cr.j.added === 1 && cr.j.candidates === 1, 'B5-056 only the unfinished item carried');
  const cr2 = await call(tr.token, 'POST', `${base}/b5/agenda-carry`, {});
  ok(cr2.j.added === 0 && cr2.j.skippedDuplicates === 1, 'B5-056 second carry adds nothing');
  const bud = (await call(tr.token, 'GET', `/api/v1/b5/trainer/prep?sid=${sid}`)).j;
  ok(
    bud.checks.find(c => c.check === 'Agenda prepared').ok === true,
    'B5-048 prep checklist sees the carried agenda',
  );
  // B5-042 double booking and B5-037 overrun clash
  const mk = (s, e, st = 'scheduled', lead = L.lead.id) => {
    const k = ctx.db
      .t('classes')
      .insert({ ...L.cls, id: undefined, createdAt: undefined, leadId: lead, title: 'Dbl ' + s });
    return ctx.db.t('sessions').insert({
      classId: k.id,
      seq: 1,
      plannedStart: s,
      plannedEnd: e,
      actualStart: null,
      actualEnd: null,
      status: st,
      substituteLeadId: null,
    });
  };
  const f = Date.now() + 2 * 86400000;
  mk(f, f + 3600000);
  mk(f + 1800000, f + 5400000);
  await auto('trainer-double-book-guard').run(true);
  await auto('trainer-double-book-guard').run(true);
  ok(alerts('trainer.double_booked').length === 1, 'B5-042 one alert for the overlapping pair');
  ctx.db.t('sessions').update(sid, { plannedEnd: Date.now() - 10 * 60000 });
  mk(Date.now() + 10 * 60000, Date.now() + 70 * 60000);
  await auto('overrun-clash-alert').run(true);
  await auto('overrun-clash-alert').run(true);
  ok(alerts('overrun.clash').filter(a => a.sessionId === sid).length === 1, 'B5-037 one clash alert');
  // B5-043 invite sweeper
  const old = ctx.db.t('invites').insert({
      sessionId: sid,
      userId: u1.id,
      role: 'student',
      exp: Date.now() - 30 * 86400000,
      usedAt: null,
      createdBy: L.lead.id,
    }),
    fresh = ctx.db.t('invites').insert({
      sessionId: sid,
      userId: u1.id,
      role: 'student',
      exp: Date.now() - 2 * 86400000,
      usedAt: null,
      createdBy: L.lead.id,
    });
  await auto('expired-invite-sweeper').run(true);
  ok(
    !ctx.db.t('invites').get(old.id) && !!ctx.db.t('invites').get(fresh.id),
    'B5-043 only the long-expired invite removed',
  );
}
