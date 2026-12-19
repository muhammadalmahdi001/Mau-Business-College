// Known-answer tests for B8-043..B8-056 (in-class automation). Automations are triggered with automations.get(id).run(true); GET routes never change state.
import { mkClass, mkSess, mkLive, ended, HOUR, DAY } from '../lib/mk8.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, tr2, st1, st2 } = W;
  const A = p => call(adm.token, 'GET', p);
  const run = id => ctx.kit.automations.get(id).run(true);
  const uid = e => ctx.identity.ensure(e).id;
  const now = Date.now();
  const q = o => '?' + new URLSearchParams(o);
  const Q = ctx.db.t('questions');
  // B8-043
  const pc = mkClass(ctx, { title: 'Parking class' });
  const E = ended(ctx, pc, now - 2 * HOUR, 60, { actualStart: now - 2 * HOUR, actualEnd: now - HOUR });
  const N = mkSess(ctx, pc, now + 3 * DAY, now + 3 * DAY + HOUR);
  Q.insert({
    sessionId: E.id,
    userId: uid('ST001'),
    name: 'a',
    text: 'Why is TCP reliable?',
    status: 'open',
    votes: [],
  });
  Q.insert({
    sessionId: E.id,
    userId: uid('ST002'),
    name: 'b',
    text: 'What is a VLAN?',
    status: 'open',
    votes: [],
  });
  Q.insert({
    sessionId: E.id,
    userId: uid('ST003'),
    name: 'c',
    text: 'Answered one',
    status: 'answered',
    votes: [],
  });
  await run('parking-lot-digest');
  const D = ctx.db.t('b8_parking').find(x => x.sessionId === E.id);
  ok(
    D && D.open === 2 && D.carried === 2 && Q.count(x => x.sessionId === N.id && x.carriedFrom) === 2,
    'B8-043 two open questions digested and carried to the next session, the answered one left: ' +
      JSON.stringify(D && { o: D.open, c: D.carried }),
  );
  const n1 = ctx.db.t('notifications').count(n => n.dedupeKey === 'b8park:' + E.id);
  await run('parking-lot-digest');
  ok(
    n1 === 1 &&
      Q.count(x => x.sessionId === N.id) === 2 &&
      ctx.db.t('b8_parking').count(x => x.sessionId === E.id) === 1,
    'B8-043 lead told once; re-run adds nothing',
  );
  ok(
    (await A('/api/v1/b8/live/parking-lot')).j.rows.some(x => x.title === 'Parking class' && x.open === 2),
    'B8-043 digest listed',
  );
  // B8-044
  const L1 = mkLive(ctx, { title: 'Idle live', minAgo: 20 }),
    L2 = mkLive(ctx, { title: 'Busy live', minAgo: 20 });
  ctx.db.t('chat').insert({
    sessionId: L2.s.id,
    userId: uid('ST001'),
    name: 'x',
    role: 'student',
    text: 'hello',
    kind: 'msg',
    deleted: false,
    ts: now - 60000,
  });
  const bank = ctx.b7.bank({ cohortId: 'C2026-ICT' });
  let r = (await A('/api/v1/b8/live/idle-polls')).j;
  const i1 = r.rows.find(x => x.title === 'Idle live');
  ok(
    i1 && bank.some(b => b.text === i1.suggestion) && !r.rows.some(x => x.title === 'Busy live'),
    'B8-044 idle class gets a bank question, the class with chat does not: ' + JSON.stringify(i1),
  );
  await run('idle-poll-suggester');
  const sg = () => ctx.db.t('b8_poll_suggestions').count(x => x.sessionId === L1.s.id);
  const c1 = sg();
  await run('idle-poll-suggester');
  ok(
    c1 === 1 && sg() === 1 && !ctx.db.t('b8_poll_suggestions').find(x => x.sessionId === L2.s.id),
    'B8-044 one suggestion stored; none repeated inside 30 minutes',
  );
  // B8-045
  const G = mkLive(ctx, {
    title: 'Groups live',
    students: ['ST001', 'ST002', 'ST003', 'ST004', 'ST005', 'ST006'],
  });
  const prev = ended(ctx, G.cls, now - 5 * DAY);
  const pairs = [
    ['ST001', 'ST002'],
    ['ST003', 'ST004'],
    ['ST005', 'ST006'],
  ];
  pairs.forEach((p, i) =>
    p.forEach(e =>
      ctx.db.t('breakout_history').insert({
        sessionId: prev.id,
        type: 'assigned',
        ts: now - 5 * DAY,
        userId: uid(e),
        room: 'room' + (i + 1),
      }),
    ),
  );
  r = (await call(tr.token, 'GET', `/api/v1/sessions/${G.s.id}/b8/breakout-groups?groups=3`)).j;
  ok(
    r.rows.length === 3 &&
      r.repeatedPairs === 0 &&
      r.rows.every(x => x.members.split(', ').length === 2) &&
      pairs.every(
        ([a, b]) =>
          !r.rows.some(
            x => x.members.includes(ctx.kit.userName(uid(a))) && x.members.includes(ctx.kit.userName(uid(b))),
          ),
      ),
    'B8-045 three pairs, none repeating an earlier pair: ' + JSON.stringify(r.rows),
  );
  ok(
    (await call(tr.token, 'GET', `/api/v1/sessions/${G.s.id}/b8/breakout-groups?groups=1`)).s === 400,
    'B8-045 one group refused',
  );
  ok(
    (await call(st1.token, 'GET', `/api/v1/sessions/${G.s.id}/b8/breakout-groups?groups=3`)).s === 403,
    'B8-045 student refused',
  );
  const ap = await call(tr.token, 'POST', `/api/v1/sessions/${G.s.id}/b8/breakout-groups`, { groups: 3 });
  ok(
    ap.s === 200 &&
      ctx.sstate(G.s.id, 'breakouts', {}).rooms.length === 3 &&
      ctx.db.t('breakout_history').count(h => h.sessionId === G.s.id && h.type === 'assigned') === 6,
    'B8-045 applied: 3 rooms and 6 history entries',
  );
  // B8-046
  const B1 = mkLive(ctx, { title: 'Rooms old' }),
    B2 = mkLive(ctx, { title: 'Rooms new' });
  for (const [L, age] of [
    [B1, 30],
    [B2, 2],
  ]) {
    ctx.sstate(L.s.id, 'breakouts', { rooms: [] }).rooms = [
      { id: 'room1', name: 'R1', members: [L.us[0].id, L.us[1].id] },
    ];
    for (const u of [L.us[0], L.us[1]])
      ctx.db
        .t('breakout_history')
        .insert({ sessionId: L.s.id, type: 'assigned', ts: now - age * 60000, userId: u.id, room: 'room1' });
  }
  await run('breakout-auto-recall');
  ok(
    ctx.sstate(B1.s.id, 'breakouts', {}).rooms.length === 0 &&
      ctx.db.t('breakout_history').count(h => h.sessionId === B1.s.id && h.type === 'returned') === 2 &&
      ctx.sstate(B2.s.id, 'breakouts', {}).rooms.length === 1,
    'B8-046 the 30-minute room recalled (2 returns), the 2-minute room left open',
  );
  await run('breakout-auto-recall');
  ok(
    ctx.db.t('breakout_history').count(h => h.sessionId === B1.s.id && h.type === 'returned') === 2,
    'B8-046 not recalled twice',
  );
  // B8-047
  const C = mkLive(ctx, { title: 'Flood live' });
  for (let i = 0; i < 25; i++)
    ctx.db.t('chat').insert({
      sessionId: C.s.id,
      userId: uid('ST001'),
      name: 'x',
      role: 'student',
      text: 'm' + i,
      kind: 'msg',
      deleted: false,
      ts: now - 1000,
    });
  await run('chat-rate-governor');
  const gov = ctx.db.t('b8_chat_gov').find(x => x.sessionId === C.s.id);
  ok(
    ctx.sstate(C.s.id, 'chatcfg', {}).mode === 'staff_only' && gov && gov.prevMode === null,
    'B8-047 flood pauses student chat (previous mode remembered)',
  );
  for (const c of ctx.db.t('chat').where(c => c.sessionId === C.s.id))
    ctx.db.t('chat').update(c.id, { deleted: true });
  ctx.db.t('b8_chat_gov').update(gov.id, { until: now - 1 });
  await run('chat-rate-governor');
  ok(
    ctx.sstate(C.s.id, 'chatcfg', {}).mode === null && ctx.db.t('b8_chat_gov').get(gov.id).restored,
    'B8-047 restored after the pause when calm',
  );
  // B8-048
  const H = mkLive(ctx, { title: 'Hands live' });
  ctx
    .sstate(H.s.id, 'hands', { queue: [] })
    .queue.push(
      { userId: H.us[0].id, name: 'Zed', ts: now - 6 * 60000 },
      { userId: H.us[1].id, name: 'Yan', ts: now - 60000 },
    );
  r = (await A('/api/v1/b8/live/hand-aging')).j;
  const hr = r.rows.filter(x => x.title === 'Hands live');
  ok(
    hr.length === 1 && hr[0].name === 'Zed' && hr[0].position === 1 && Math.abs(hr[0].waitedMin - 6) < 0.2,
    'B8-048 only the 6-minute hand listed: ' + JSON.stringify(hr),
  );
  await run('hand-queue-aging');
  await run('hand-queue-aging');
  ok(
    ctx.db.t('notifications').count(n => n.type === 'live.hand_waiting' && n.sessionId === H.s.id) === 1,
    'B8-048 lead nudged once',
  );
  // B8-049
  const AG = mkLive(ctx, { title: 'Agenda live', minAgo: 30, endIn: 10 });
  const ag = ctx.sstate(AG.s.id, 'agenda', { items: [], currentId: null });
  ag.items = [1, 2, 3, 4].map(i => ({ id: 'a' + i, title: 'Item ' + i, minutes: 10, done: i <= 2 }));
  r = (await A('/api/v1/b8/live/agenda-drift')).j;
  const ar = r.rows.find(x => x.title === 'Agenda live');
  ok(
    ar && Math.abs(ar.pace - 1.5) < 0.01 && Math.abs(ar.overrunMin - 20) < 0.6,
    'B8-049 pace 30/20 = 1.5, finish 60 min vs planned 40 = +20 min: ' + JSON.stringify(ar),
  );
  // B8-050
  const RC = mkClass(ctx, { title: 'Recap class' });
  const RS = ended(ctx, RC, now - 90 * 60000, 60, {
    actualStart: now - 90 * 60000,
    actualEnd: now - 30 * 60000,
  });
  Q.insert({ sessionId: RS.id, userId: uid('ST001'), name: 'a', text: 'Q one', status: 'open', votes: [] });
  Q.insert({ sessionId: RS.id, userId: uid('ST002'), name: 'b', text: 'Q two', status: 'open', votes: [] });
  Q.insert({
    sessionId: RS.id,
    userId: uid('ST003'),
    name: 'c',
    text: 'Q three',
    status: 'answered',
    answer: 'Because',
    votes: [],
  });
  const pl = ctx.db
    .t('polls')
    .insert({ sessionId: RS.id, title: 'Recap poll', type: 'single', options: [], status: 'closed' });
  for (const e of ['ST001', 'ST002'])
    ctx.db.t('poll_responses').insert({ pollId: pl.id, sessionId: RS.id, userId: uid(e), choices: ['a'] });
  ctx.db.t('materials').insert({ sessionId: RS.id, status: 'published', name: 'notes.pdf' });
  await run('end-of-class-recap');
  const rec = ctx.db.t('b8_recaps').find(x => x.sessionId === RS.id);
  ok(
    rec &&
      rec.counts.questions === 3 &&
      rec.counts.polls === 1 &&
      rec.counts.files === 1 &&
      /2 response/.test(rec.html) &&
      /Because/.test(rec.html) &&
      /notes\.pdf/.test(rec.html),
    'B8-050 recap holds 3 questions, poll with 2 responses, 1 file: ' + JSON.stringify(rec?.counts),
  );
  await run('end-of-class-recap');
  ok(
    ctx.db.t('b8_recaps').count(x => x.sessionId === RS.id) === 1 &&
      ctx.db.t('notifications').count(n => n.dedupeKey === 'b8recap:' + RS.id) > 0,
    'B8-050 one recap per class; roster notified',
  );
  const g = await call(st1.token, 'GET', `/api/v1/sessions/${RS.id}/b8/recap`);
  ok(g.s === 200 && g.j.counts.questions === 3, 'B8-050 enrolled student reads it');
  const outsider = ['ST016', 'ST020', 'ST025', 'ST030'].find(e => !ctx.portal.isEnrolled(e, 'C2026-ICT'));
  ok(
    !outsider ||
      (await call((await t.login(outsider)).token, 'GET', `/api/v1/sessions/${RS.id}/b8/recap`)).s === 403,
    'B8-050 student of another cohort refused',
  );
  // B8-051
  const LJ = mkLive(ctx, {
    title: 'Late joiner',
    students: ['ST001', 'ST002'],
    minAgo: 20,
    adm: i => (i === 1 ? 9 * 60000 : 60000),
  });
  const st0 = LJ.s.actualStart;
  ctx.db.t('polls').insert({
    sessionId: LJ.s.id,
    title: 'Early poll',
    type: 'single',
    options: [],
    status: 'open',
    createdAt: st0 + 2 * 60000,
  });
  ctx.db.t('polls').insert({
    sessionId: LJ.s.id,
    title: 'After poll',
    type: 'single',
    options: [],
    status: 'open',
    createdAt: st0 + 12 * 60000,
  });
  ctx.db
    .t('materials')
    .insert({ sessionId: LJ.s.id, status: 'published', name: 'slides.pdf', createdAt: st0 + 3 * 60000 });
  ctx.sstate(LJ.s.id, 'agenda', { items: [], currentId: null }).items = [
    { id: 'a1', title: 'Intro', minutes: 5, done: true },
  ];
  r = (await call(st2.token, 'GET', `/api/v1/sessions/${LJ.s.id}/b8/catchup-card`)).j;
  ok(
    r.minutesMissed === 9 &&
      r.rows.some(x => x.text.startsWith('Early poll')) &&
      !r.rows.some(x => x.text.startsWith('After poll')) &&
      r.rows.some(x => x.kind === 'file') &&
      r.rows.some(x => x.text === 'Intro'),
    'B8-051 9 minutes missed; early poll, file and finished agenda item listed, later poll not: ' +
      JSON.stringify(r.rows),
  );
  r = (await call(st1.token, 'GET', `/api/v1/sessions/${LJ.s.id}/b8/catchup-card`)).j;
  ok(r.minutesMissed === 1 && r.rows.length >= 0, 'B8-051 on-time student: 1 minute');
  // B8-052
  const SH = mkLive(ctx, { title: 'Share live' });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ap1 = (type, e) =>
    ctx.audit.append({ type, sessionId: SH.s.id, actorId: uid(e), actorRole: 'student', payload: {} });
  ap1('screenshare.start', 'ST001');
  await sleep(150);
  ap1('screenshare.stop', 'ST001');
  ap1('screenshare.start', 'ST002');
  await sleep(80);
  ap1('screenshare.stop', 'ST002');
  const evs = ctx.audit.read().filter(e => e.sessionId === SH.s.id && /^screenshare/.test(e.type));
  const dur = [
    [0, 1],
    [2, 3],
  ].map(([a, b]) => Math.round((evs[b].ts - evs[a].ts) / 100) / 10);
  r = (await call(tr.token, 'GET', `/api/v1/sessions/${SH.s.id}/b8/share-dwell`)).j;
  const s1 = r.rows.find(x => x.name === ctx.kit.userName(uid('ST001'))),
    s2 = r.rows.find(x => x.name === ctx.kit.userName(uid('ST002')));
  ok(
    s1.seconds === dur[0] &&
      s2.seconds === dur[1] &&
      s1.turns === 1 &&
      r.rows[0].name === s1.name &&
      r.monopolised === false,
    `B8-052 dwell ${dur} s equals ledger timestamps: ` + JSON.stringify(r.rows),
  );
  // B8-053
  const TO = mkLive(ctx, { title: 'Turnout live', minAgo: 15 });
  await run('turnout-milestones');
  r = (await A('/api/v1/b8/live/turnout')).j;
  const tw = r.rows.find(x => x.title === 'Turnout live');
  const rosterN = ctx.kit.rosterOf(TO.s).filter(u => ctx.kit.user(u)?.role === 'student').length;
  ok(
    tw &&
      tw.admitted === 3 &&
      tw.roster === rosterN &&
      tw.state === 'low turnout' &&
      tw.turnoutPct === Math.round((1000 * 3) / rosterN) / 10 &&
      tw.curve === '0m:3',
    'B8-053 3 of ' + rosterN + ' admitted after 15 minutes = low turnout: ' + JSON.stringify(tw),
  );
  ok(
    ctx.db.t('b3_alerts').count(a => a.key === 'b8low:' + TO.s.id) === 1,
    'B8-053 exactly one low-turnout alert',
  );
  // B8-054
  const CP = mkLive(ctx, { title: 'Pace live' });
  const words = n => Array.from({ length: n }, () => 'word').join(' ');
  for (const [tRel, n] of [
    [10, 150],
    [310, 900],
    [610, 1000],
  ])
    ctx.db.t('b3_caption_lines').insert({ sessionId: CP.s.id, text: words(n), lang: 'en', ts: now, tRel });
  r = (await call(tr.token, 'GET', `/api/v1/sessions/${CP.s.id}/b8/talk-pace`)).j;
  ok(
    r.rows.map(x => x.wpm).join() === '30,180,200' && r.rows.map(x => x.flag).join() === 'slow,ok,too fast',
    'B8-054 30 / 180 / 200 wpm → slow / ok / too fast: ' + JSON.stringify(r.rows),
  );
  // B8-055
  const WB = mkLive(ctx, { title: 'Board live' });
  const wb = ctx.sstate(WB.s.id, 'wb', () => ({ pages: [{ id: 'p1', ops: [] }], current: 'p1', version: 0 }));
  wb.pages[0].ops.push({ t: 'line' }, { t: 'text' });
  await run('whiteboard-autosnapshot');
  const cnt = () => ctx.db.t('wb_snapshots').count(x => x.sessionId === WB.s.id && x.reason === 'auto');
  const a1 = cnt();
  await run('whiteboard-autosnapshot');
  const a2 = cnt();
  wb.pages[0].ops.push({ t: 'rect' });
  ctx.db
    .t('wb_snapshots')
    .where(x => x.sessionId === WB.s.id)
    .forEach(x => ctx.db.t('wb_snapshots').update(x.id, { ts: now - 10 * 60000 }));
  await run('whiteboard-autosnapshot');
  ok(
    a1 === 1 && a2 === 1 && cnt() === 2,
    'B8-055 saved once, not again unchanged, saved again after a change and the gap: ' + [a1, a2, cnt()],
  );
  for (let i = 0; i < 24; i++)
    ctx.db.t('wb_snapshots').insert({
      sessionId: WB.s.id,
      page: 'p1',
      ops: [],
      version: 0,
      reason: 'auto',
      hash: 'old' + i,
      ts: now - (100 + i) * 60000,
    });
  ctx.db
    .t('wb_snapshots')
    .insert({ sessionId: WB.s.id, page: 'p1', ops: [], version: 0, reason: 'manual', ts: now - 500 * 60000 });
  wb.pages[0].ops.push({ t: 'circle' });
  ctx.db
    .t('wb_snapshots')
    .where(x => x.sessionId === WB.s.id && x.reason === 'auto' && !x.hash.startsWith('old'))
    .forEach(x => ctx.db.t('wb_snapshots').update(x.id, { ts: now - 20 * 60000 }));
  await run('whiteboard-autosnapshot');
  ok(
    cnt() === 20 &&
      ctx.db.t('wb_snapshots').count(x => x.sessionId === WB.s.id && x.reason === 'manual') === 1,
    'B8-055 only the newest 20 automatic snapshots kept; the manual one untouched: ' + cnt(),
  );
  // B8-056
  const QD = mkLive(ctx, { title: 'Dupes live' });
  const mq = (e, text, k) =>
    Q.insert({
      sessionId: QD.s.id,
      userId: uid(e),
      name: e,
      text,
      status: 'open',
      votes: [],
      createdAt: now - 1000 + k,
    });
  const qa = mq('ST001', 'How do I configure the router gateway address', 1),
    qb = mq('ST002', 'how to configure router gateway address?', 2),
    qc = mq('ST003', 'What is a subnet mask', 3);
  r = (await A('/api/v1/b8/live/question-dupes')).j;
  ok(
    r.rows.some(x => x.title === 'Dupes live' && x.askedBy === 2),
    'B8-056 repeat spotted without changing anything',
  );
  ok(!Q.get(qb.id).dupOf, 'B8-056 GET leaves data untouched');
  await run('question-dedupe-live');
  ok(
    Q.get(qb.id).dupOf === qa.id &&
      Q.get(qa.id).askedCount === 2 &&
      !Q.get(qc.id).dupOf &&
      Q.get(qb.id).status === 'open',
    'B8-056 second linked to first, count 2, unrelated untouched, nothing closed',
  );
  ok((await call(st1.token, 'GET', '/api/v1/b8/live/question-dupes')).s === 403, 'B8-056 student refused');
}
