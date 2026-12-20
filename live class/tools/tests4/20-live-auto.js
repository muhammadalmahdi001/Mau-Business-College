// Live-class features and autonomous services, with idempotency checks.
import { makeLive } from '../lib/seed.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { tr, adm, st1, st2, U } = W;
  const auto = id => ctx.kit.automations.get(id);
  const notes = (type, uid) =>
    ctx.db
      .t('notifications')
      .all()
      .filter(n => n.type === type && (!uid || n.userId === uid));
  const alerts = kind =>
    ctx.db
      .t('b3_alerts')
      .all()
      .filter(a => a.kind === kind);
  const L = makeLive(ctx, ['ST001', 'ST002', 'ST003']);
  const sid = L.session.id;
  const u1 = U('ST001'),
    u2 = U('ST002'),
    u3 = U('ST003');
  // B4-020 speaker queue fairness: ST001 raised first but has 3 chats → penalty 90 s puts ST002 first
  const now = Date.now();
  const hq = ctx.sstate(sid, 'hands', { queue: [] });
  hq.queue.push(
    { userId: u1.id, name: u1.name, ts: now - 20000 },
    { userId: u2.id, name: u2.name, ts: now - 10000 },
  );
  for (let i = 0; i < 3; i++)
    ctx.db.t('chat').insert({
      sessionId: sid,
      userId: u1.id,
      name: u1.name,
      role: 'student',
      text: 'hello ' + i,
      kind: 'msg',
      to: null,
      deleted: false,
      ts: now - 5000,
    });
  const q = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/speaker-queue`)).j.queue;
  ok(
    q[0].name === u2.name && q[0].fifoPos === 2 && q[1].interactions === 3,
    'B4-020 fairness puts the quieter student first',
  );
  const mine = (await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b4/speaker-queue`)).j;
  ok(mine.mine.position === 2 && !mine.queue, 'B4-020 student sees only own position');
  // B4-021 catch-up: join time earlier vs 10 min after start
  ctx.db
    .t('memberships')
    .all()
    .filter(m => m.sessionId === sid && m.userId === u1.id)
    .forEach(m => ctx.db.t('memberships').update(m.id, { joinedAt: L.session.actualStart + 10 * 60000 }));
  ctx
    .sstate(sid, 'agenda', { items: [], currentId: null })
    .items.push({ id: 'a1', title: 'Intro', minutes: 5, done: true });
  const cu = (await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b4/catchup`)).j;
  ok(
    cu.card.missedMin === 10 && cu.showCard && cu.lists.agendaDone[0] === 'Intro',
    'B4-021 catch-up reports 10 minutes missed and the finished agenda item',
  );
  // B4-022 room health: clean → 100, then poor quality + disconnects lowers with listed reasons
  const h0 = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/room-health`)).j;
  ok(h0.score === 100 && h0.light === 'green', 'B4-022 clean room scores 100 green');
  for (let i = 0; i < 4; i++)
    ctx.db.t('quality').insert({
      sessionId: sid,
      userId: u1.id,
      tier: 'poor',
      rttMs: 900,
      lossPct: 9,
      kbps: 90,
      ts: Date.now(),
    });
  ctx.db
    .t('memberships')
    .all()
    .filter(m => m.sessionId === sid && m.userId === u3.id)
    .forEach(m => ctx.db.t('memberships').update(m.id, { state: 'disconnected' }));
  const h1 = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/room-health`)).j;
  ok(
    h1.score === 54 && h1.light === 'amber' && h1.reasons.length === 2,
    `B4-022 100 − 40 (all poor) − 6 (one disconnected) = 54 (${h1.score})`,
  );
  const hs = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b4/room-health`);
  ok(hs.s === 403, 'B4-022 students cannot read room health');
  // B4-023 poll non-responders
  const p = ctx.db.t('polls').insert({
    sessionId: sid,
    title: 'P1',
    type: 'single',
    options: [
      { id: 'a', text: 'Yes' },
      { id: 'b', text: 'No' },
    ],
    correct: 'a',
    points: 1,
    anonymous: false,
    status: 'open',
  });
  ctx.db
    .t('poll_responses')
    .insert({ pollId: p.id, sessionId: sid, userId: u1.id, score: 1, submittedAt: Date.now() });
  const pg = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/poll-gaps`)).j.polls[0];
  ok(
    pg.answered === 1 && pg.eligible === 3 && pg.ratePct === 33.3 && pg.advice.startsWith('Low'),
    'B4-023 one of three answered → 33.3% and a re-poll hint',
  );
  // B4-031 understanding gauge
  const ug = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/understanding`)).j;
  ok(ug.polls[0].correctPct === 100 && ug.gaugePct === 100, 'B4-031 one correct response → 100%');
  // B4-028 question triage priority = votes + wait/2
  ctx.db.t('questions').insert({
    sessionId: sid,
    userId: u1.id,
    name: u1.name,
    text: 'old quiet question',
    segmentId: null,
    status: 'open',
    votes: [],
    createdAt: Date.now() - 20 * 60000,
  });
  ctx.db.t('questions').insert({
    sessionId: sid,
    userId: u2.id,
    name: u2.name,
    text: 'new popular question',
    segmentId: null,
    status: 'open',
    votes: [u1.id, u2.id, u3.id],
    createdAt: Date.now() - 60000,
  });
  const qt = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/question-triage`)).j.questions;
  ok(
    qt[0].text.startsWith('old') && qt[0].overdue && qt[0].priority === 10 && qt[1].priority === 3.5,
    `B4-028 priorities 10 and 3.5 (${qt.map(x => x.priority)})`,
  );
  // B4-024 dead air: class live 30 min with no interaction → alert once (idempotent)
  ctx.db.t('sessions').update(sid, { actualStart: Date.now() - 40 * 60000 });
  for (const c of ctx.db
    .t('chat')
    .all()
    .filter(c => c.sessionId === sid))
    ctx.db.t('chat').update(c.id, { ts: Date.now() - 30 * 60000 });
  for (const p2 of ctx.db
    .t('poll_responses')
    .all()
    .filter(x => x.sessionId === sid))
    ctx.db.t('poll_responses').update(p2.id, { submittedAt: Date.now() - 30 * 60000 });
  for (const qq of ctx.db
    .t('questions')
    .all()
    .filter(x => x.sessionId === sid))
    ctx.db.t('questions').update(qq.id, { createdAt: Date.now() - 30 * 60000 });
  const before = alerts('dead_air').length;
  await auto('dead-air-detector').run(true);
  await auto('dead-air-detector').run(true);
  ok(alerts('dead_air').length === before + 1, 'B4-024 dead-air alert raised exactly once for two runs');
  // B4-027 chat flood
  for (let i = 0; i < 7; i++)
    ctx.db.t('chat').insert({
      sessionId: sid,
      userId: u2.id,
      name: u2.name,
      role: 'student',
      text: 'spam ' + i,
      kind: 'msg',
      to: null,
      deleted: false,
      ts: Date.now(),
    });
  const b27 = alerts('chat_flood').length;
  await auto('chat-flood-detector').run(true);
  await auto('chat-flood-detector').run(true);
  ok(alerts('chat_flood').length === b27 + 1, 'B4-027 flood alert once per student');
  // B4-081 chat spam fingerprint
  for (let i = 0; i < 3; i++)
    ctx.db.t('chat').insert({
      sessionId: sid,
      userId: [u1, u2, u3][i].id,
      name: 'x',
      role: 'student',
      text: `Win a FREE phone at site${i}.example now!!`,
      kind: 'msg',
      to: null,
      deleted: false,
      ts: Date.now(),
    });
  const cr = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/chat-repeats`)).j.repeats;
  ok(
    cr.some(x => x.count === 3 && x.senders === 3),
    'B4-081 identical message from 3 senders fingerprinted',
  );
  // B4-034 exit ticket
  ctx.db.t('classes').update(L.cls.id, { outcomes: ['Explain IP addressing', 'Configure a router'] });
  const closed = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b4/exit-ticket`, { ratings: [4, 2] });
  ok(closed.s === 409, 'B4-034 ticket closed before the last 15 minutes');
  ctx.db.t('sessions').update(sid, { plannedEnd: Date.now() + 10 * 60000 });
  const bad = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b4/exit-ticket`, { ratings: [4, 9] });
  ok(bad.s === 400, 'B4-034 rating 9 rejected');
  ok(
    (await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b4/exit-ticket`, { ratings: [4, 2] })).s ===
      200 &&
      (await call(st2.token, 'POST', `/api/v1/sessions/${sid}/b4/exit-ticket`, { ratings: [5, 1] })).s ===
        200,
    'B4-034 two tickets accepted',
  );
  const again = (await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b4/exit-ticket`, { ratings: [3, 2] }))
    .j;
  ok(again.replaced === true, 'B4-034 resubmitting replaces');
  const ex = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/exit-ticket`)).j;
  ok(
    ex.outcomes[0].mean === 4 && ex.outcomes[1].mean === 1.5 && ex.outcomes[1].lowPct === 100,
    'B4-034 means 4 and 1.5',
  );
  // B4-025 agenda fit: 60 min of agenda with only 10 minutes left → cut from the tail
  const ag = ctx.sstate(sid, 'agenda', { items: [], currentId: null });
  ag.items = [
    { id: 'a1', title: 'Intro', minutes: 5, done: true },
    { id: 'a2', title: 'Core', minutes: 20, done: false },
    { id: 'a3', title: 'Lab', minutes: 30, done: false },
    { id: 'a4', title: 'Wrap', minutes: 10, done: false },
  ];
  ag.currentId = 'a2';
  const af = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/agenda-fit`)).j;
  ok(
    af.remainingMin === 60 &&
      af.fits === false &&
      af.items.find(i => i.title === 'Wrap').verdict.startsWith('defer') &&
      af.items.find(i => i.title === 'Lab').verdict.startsWith('defer') &&
      af.items.find(i => i.title === 'Core').verdict === 'in progress',
    'B4-025 defers Wrap and Lab, keeps the running item',
  );
  // B4-060 consent gate
  const cg0 = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/consent-gate`)).j;
  ctx.db
    .t('consents')
    .insert({ sessionId: sid, userId: u1.id, noticeVersion: 1, kind: 'acknowledgement', ts: Date.now() });
  const cg1 = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/consent-gate`)).j;
  ok(
    cg0.missing.length === 2 && cg1.missing.length === 1 && !cg1.ready,
    'B4-060 missing list shrinks 2 → 1 after one acknowledgement (disconnected student not counted as present)',
  );
  // B4-079 impersonation
  ctx.db
    .t('memberships')
    .all()
    .filter(m => m.sessionId === sid && m.userId === u3.id)
    .forEach(m => ctx.db.t('memberships').update(m.id, { displayName: L.lead.name.replace(/o/g, '0') }));
  const nc = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/name-check`)).j.findings;
  ok(
    nc.some(f => f.kind === 'imitates staff'),
    'B4-079 look-alike of the trainer name flagged',
  );
  // B4-029/030 multi-device + reconnect storm
  for (let i = 0; i < 3; i++)
    ctx.db
      .t('mevents')
      .insert({ sessionId: sid, userId: u2.id, type: 'reconnected', ts: Date.now() - i * 60000 });
  ctx.db.t('mevents').insert({
    sessionId: sid,
    userId: u2.id,
    type: 'multi_device_detected',
    ts: Date.now(),
    meta: { devices: 2 },
  });
  const rs = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/reconnects`)).j.students.find(
    x => x.name === u2.name,
  );
  ok(
    rs.worstWindowReconnects === 3 && rs.advice.startsWith('Unstable'),
    'B4-030 three reconnects in 10 min → unstable',
  );
  const md = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/multi-device`)).j.students;
  ok(md.length === 1 && md[0].times === 1, 'B4-029 duplicate-device student listed');
  ok(
    (await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b4/multi-device/${u2.id}/reset`)).s === 403,
    'B4-029 students cannot reset others',
  );
  ok(
    (await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b4/multi-device/${u2.id}/reset`)).s === 200,
    'B4-029 lead can reset',
  );
  // B4-032 present at risk: seeded cohort history gives weak students (k%6==0) low rates; ST001 index 0 is weak
  const ar = (await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b4/present-at-risk`)).j.students;
  ok(
    Array.isArray(ar) && ar.every(x => x.ratePct === null || x.ratePct < 70 || x.recentMissed >= 2),
    'B4-032 every listed student meets a risk rule',
  );
  // ---- autonomous services with idempotency
  const old = Date.now() - 3 * 3600000;
  const mk = (over = {}) => {
    const m = makeLive(ctx, ['ST001', 'ST002'], { minutesAgo: 200 });
    ctx.db
      .t('sessions')
      .update(m.session.id, { status: 'ended', actualEnd: Date.now() - 60 * 60000, ...over });
    return m;
  };
  const ended = mk();
  for (const u of [u1, u2])
    ctx.db.t('attendance').insert({
      sessionId: ended.session.id,
      userId: u.id,
      computed: {
        attendedMs: 3600000,
        firstAdmittedAt: ended.session.plannedStart,
        intervals: [],
        timeline: [],
      },
      technicalStatus: 'present',
      officialStatus: 'present',
      state: 'pending',
    });
  ctx.db.t('feedback').insert({
    sessionId: ended.session.id,
    userId: u2.id,
    clarity: 4,
    pace: 4,
    tech: 4,
    comment: '',
    ts: Date.now(),
  });
  await auto('feedback-prompt-nudge').run(true);
  await auto('feedback-prompt-nudge').run(true);
  ok(
    notes('b4.feedback_prompt', u1.id).length === 1 && notes('b4.feedback_prompt', u2.id).length === 0,
    'B4-037 only the student without feedback is nudged, once',
  );
  await auto('post-class-lead-summary').run(true);
  await auto('post-class-lead-summary').run(true);
  ok(
    notes('b4.class_summary', ended.lead.id).filter(n => n.sessionId === ended.session.id).length === 1,
    'B4-052 lead summary sent once',
  );
  await auto('notes-completion-reminder').run(true);
  await auto('notes-completion-reminder').run(true);
  ok(
    notes('b4.notes_reminder', ended.lead.id).filter(n => n.sessionId === ended.session.id).length === 1,
    'B4-045 notes reminder once',
  );
  await auto('attendance-finalisation-chaser').run(true);
  ok(true, 'B4-054 ran');
  ctx.db.t('sessions').update(ended.session.id, { actualEnd: Date.now() - 30 * 3600000 });
  await auto('attendance-finalisation-chaser').run(true);
  await auto('attendance-finalisation-chaser').run(true);
  ok(
    notes('b4.finalise_chase', ended.lead.id).filter(n => n.sessionId === ended.session.id).length === 1,
    'B4-054 non-final attendance chased once after 24 h',
  );
  ctx.db.t('sessions').update(ended.session.id, { actualEnd: Date.now() - 60 * 60000 });
  const qz = ctx.db.t('quizzes').insert({
    sessionId: ended.session.id,
    title: 'Left open',
    kind: 'quick',
    questions: [],
    status: 'open',
  });
  const pl = ctx.db.t('polls').insert({
    sessionId: ended.session.id,
    title: 'Left open poll',
    type: 'single',
    options: [
      { id: 'a', text: 'a' },
      { id: 'b', text: 'b' },
    ],
    correct: null,
    points: 0,
    anonymous: false,
    status: 'open',
  });
  await auto('abandoned-quiz-closer').run(true);
  await auto('abandoned-poll-closer').run(true);
  ok(
    ctx.db.t('quizzes').get(qz.id).status === 'closed' && ctx.db.t('polls').get(pl.id).status === 'closed',
    'B4-043 and B4-044: abandoned quiz and poll closed',
  );
  const ghost = ctx.db
    .t('memberships')
    .all()
    .filter(m => m.sessionId === ended.session.id && m.state === 'active').length;
  ok(ghost >= 3, 'ghost members exist before healing (' + ghost + ')');
  await auto('ghost-member-healer').run(true);
  ok(
    ctx.db
      .t('memberships')
      .all()
      .filter(m => m.sessionId === ended.session.id && m.state === 'active').length === 0,
    'B4-051 ghost members closed',
  );
  const draft = ctx.db.t('sessions').insert({
    classId: L.cls.id,
    seq: 9,
    plannedStart: Date.now() - 10 * 86400000,
    plannedEnd: Date.now() - 10 * 86400000 + 3600000,
    actualStart: null,
    actualEnd: null,
    status: 'draft',
    substituteLeadId: null,
  });
  await auto('stale-draft-cleaner').run(true);
  ok(ctx.db.t('sessions').get(draft.id).status === 'cancelled', 'B4-053 stale draft cancelled');
  const nOld = ctx.db.t('notifications').insert({
      userId: u1.id,
      type: 'x',
      title: 't',
      body: 'b',
      read: true,
      createdAt: Date.now() - 120 * 86400000,
    }),
    nUn = ctx.db.t('notifications').insert({
      userId: u1.id,
      type: 'x',
      title: 't',
      body: 'b',
      read: false,
      createdAt: Date.now() - 120 * 86400000,
    });
  await auto('notification-pruner').run(true);
  ok(
    !ctx.db.t('notifications').get(nOld.id) && !!ctx.db.t('notifications').get(nUn.id),
    'B4-050 old read notification pruned, unread kept',
  );
  const job = ctx.db
    .t('jobs')
    .insert({ name: 'noop', payload: {}, status: 'running', attempts: 0, runAt: Date.now() });
  ctx.kit.cfg('stuck-job-reaper', { stuckMin: 10 }).set({ stuckMin: 0 });
  await auto('stuck-job-reaper').run(true);
  ok(ctx.db.t('jobs').get(job.id).status === 'running', 'B4-049 first sighting only starts the clock');
  await auto('stuck-job-reaper').run(true);
  ok(
    ctx.db.t('jobs').get(job.id).status === 'queued' && ctx.db.t('jobs').get(job.id).attempts === 1,
    'B4-049 stuck job re-queued with one attempt',
  );
  const inv = ctx.db.t('invites').insert({
    sessionId: sid,
    userId: u3.id,
    role: 'student',
    exp: Date.now() + 10 * 60000,
    usedAt: null,
    createdBy: L.lead.id,
  });
  await auto('invite-expiry-warner').run(true);
  await auto('invite-expiry-warner').run(true);
  ok(notes('b4.invite_expiring', L.lead.id).length === 1, 'B4-041 invite expiry warned once');
  const lowS = mk();
  ctx.db.t('sessions').update(lowS.session.id, { actualEnd: Date.now() - 10 * 60000 });
  await auto('low-turnout-escalation').run(true);
  ok(true, 'B4-038 ran without error (no baseline for new class)');
  const rec = ctx.db
    .t('recordings')
    .insert({ sessionId: ended.session.id, startedBy: ended.lead.id, state: 'finalizing', chunks: [] });
  const br = alerts('recording_stuck').length;
  await auto('recording-stuck-watchdog').run(true);
  await auto('recording-stuck-watchdog').run(true);
  ok(alerts('recording_stuck').length === br + 1, 'B4-040 stuck recording alerted once');
  const wr = makeLive(ctx, ['ST001'], { minutesAgo: 10 });
  ctx.db
    .t('memberships')
    .all()
    .filter(m => m.sessionId === wr.session.id && m.role === 'lead')
    .forEach(m => ctx.db.t('memberships').update(m.id, { state: 'left' }));
  ctx.db.t('memberships').insert({
    sessionId: wr.session.id,
    userId: u2.id,
    role: 'student',
    state: 'waiting',
    displayName: u2.name,
    requestedAt: Date.now() - 6 * 60000,
  });
  const bw = alerts('waiting_unattended').length;
  await auto('waiting-room-escalator').run(true);
  await auto('waiting-room-escalator').run(true);
  ok(alerts('waiting_unattended').length === bw + 1, 'B4-042 waiting-room escalation once');
  const inc = ctx.db.t('incidents').insert({
    sessionId: sid,
    reporter: u1.id,
    kind: 'technical',
    text: 'audio dead',
    severity: 'high',
    status: 'open',
    notes: [],
    createdAt: Date.now() - 5 * 3600000,
  });
  const bi = alerts('incident_overdue').length;
  await auto('incident-sla-escalator').run(true);
  await auto('incident-sla-escalator').run(true);
  ok(alerts('incident_overdue').length === bi + 1, 'B4-048 overdue high incident escalated once');
  const cor = ctx.db.t('att_corrections').insert({
    sessionId: ended.session.id,
    attendanceId: 'x',
    userId: u1.id,
    kind: 'manual',
    fromStatus: 'absent',
    toStatus: 'present',
    reason: 'r',
    submittedBy: ended.lead.id,
    status: 'pending',
    createdAt: Date.now() - 60 * 3600000,
  });
  const bc = alerts('correction_aging').length;
  await auto('correction-aging-escalator').run(true);
  await auto('correction-aging-escalator').run(true);
  ok(alerts('correction_aging').length === bc + 1, 'B4-046 aging correction escalated once');
  const dis = ctx.db.t('disputes').insert({
    sessionId: ended.session.id,
    userId: u1.id,
    attendanceId: 'x',
    statusAtDispute: 'absent',
    reason: 'was there',
    status: 'open',
    routedTo: [],
    createdAt: Date.now() - 100 * 3600000,
  });
  const bd = alerts('dispute_overdue').length;
  await auto('dispute-sla-timer').run(true);
  await auto('dispute-sla-timer').run(true);
  ok(alerts('dispute_overdue').length === bd + 1, 'B4-047 overdue dispute escalated once');
  await auto('trainer-daily-briefing').run(true);
  const cfgB = ctx.kit.cfg('trainer-daily-briefing', { hour: 6 });
  cfgB.set({ hour: 0 });
  await auto('trainer-daily-briefing').run(true);
  await auto('trainer-daily-briefing').run(true);
  ok(notes('b4.briefing', L.lead.id).length === 1, 'B4-035 one briefing per trainer per day');
  const tom = ctx.db.t('sessions').insert({
    classId: L.cls.id,
    seq: 10,
    plannedStart: Date.now() + 86400000,
    plannedEnd: Date.now() + 86400000 + 3600000,
    actualStart: null,
    actualEnd: null,
    status: 'scheduled',
    substituteLeadId: null,
  });
  ctx.kit.cfg('student-evening-agenda', { hour: 18 }).set({ hour: 0 });
  await auto('student-evening-agenda').run(true);
  await auto('student-evening-agenda').run(true);
  ok(notes('b4.evening', u1.id).length === 1, 'B4-036 one evening agenda per student per day');
  await auto('material-readiness-chaser').run(true);
  await auto('material-readiness-chaser').run(true);
  ok(
    notes('b4.material_chase', L.lead.id).length >= 1 &&
      notes('b4.material_chase', L.lead.id).length ===
        new Set(notes('b4.material_chase', L.lead.id).map(n => n.dedupeKey)).size,
    'B4-039 material chase has no duplicates',
  );
}
