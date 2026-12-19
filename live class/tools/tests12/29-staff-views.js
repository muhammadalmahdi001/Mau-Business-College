// B12-014 (LC-274) recording failure alerts; B12-015/016 are added below.
import { makeLive } from '../lib/seed.js';
import { tokenFor } from '../../src/lib/b11.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  ctx.kit
    .cfg('disk-space-guard', { warnPct: 15, criticalPct: 5, blockRecordings: true })
    .set({ blockRecordings: false });
  const live = makeLive(ctx, ['ST001']);
  const sid = live.session.id;
  const S = `/api/v1/sessions/${sid}`;
  const trTok = tokenFor(ctx, 'TR001');
  const lead = ctx.identity.ensure('TR001');
  const R = ctx.b12.recAlerts;
  const rec = (await call(trTok, 'POST', `${S}/recording/start`, {})).j;
  const rid = rec.recording?.id || rec.id;
  ok(!!rid, 'B12-014 setup: recording started');
  ok(
    R.scan().raised === 0 && ctx.db.t('b12_rec_alerts').count() === 0,
    'B12-014 a healthy recording raises nothing',
  );
  ok(
    (await call(trTok, 'POST', `${S}/recordings/${rid}/failure`, { reason: 'encoder crashed' })).s === 200,
    'B12-014 the trainer reports a failure',
  );
  await new Promise(r => setTimeout(r, 50));
  const a = ctx.db.t('b12_rec_alerts').find(x => x.recordingId === rid);
  ok(
    a && /encoder crashed/.test(a.reason),
    'B12-014 the failure is alerted immediately (no waiting for the timer)',
  );
  const al = ctx.db.t('b3_alerts').find(x => x.key === 'b12-recfail:' + rid);
  ok(al?.severity === 'critical' && al.sessionId === sid, 'B12-014 a critical alert is raised on the class');
  const nots = ctx.db
    .t('notifications')
    .where(n => n.type === 'smart.alert' && /Recording problem/.test(n.body));
  ok(
    nots.some(n => n.userId === lead.id) &&
      nots.some(n => ctx.db.t('users').get(n.userId).role === 'admin') &&
      !nots.some(n => n.userId === ctx.identity.ensure('ST001').id),
    'B12-014 the lead trainer and administrators are notified, students are not',
  );
  ok(
    R.scan().raised === 0 && ctx.db.t('b3_alerts').count(x => x.key === 'b12-recfail:' + rid) === 1,
    'B12-014 scanning again does not alert twice',
  );
  // escalation
  ok(R.scan(Date.now() + 60000).escalated === 0, 'B12-014 no escalation inside five minutes');
  const esc = R.scan(Date.now() + 6 * 60000);
  ok(
    esc.escalated === 1 &&
      ctx.db.t('b3_alerts').find(x => x.key === 'b12-recfail-esc:' + rid)?.audience === 'admins',
    'B12-014 after five minutes without acknowledgement administrators get an escalation',
  );
  ok(R.scan(Date.now() + 7 * 60000).escalated === 0, 'B12-014 the escalation is sent once');
  // acknowledge
  ok(
    (await call(st1.token, 'POST', `${S}/b12/recording-alerts/${rid}/ack`, {})).s === 403,
    'B12-014 students cannot acknowledge',
  );
  const ack = await call(trTok, 'POST', `${S}/b12/recording-alerts/${rid}/ack`, {});
  ok(ack.s === 200 && ack.j.alert.ackBy === lead.id, 'B12-014 staff acknowledge and it is recorded');
  ok(
    !(await call(adm.token, 'GET', '/api/v1/b12/recording-alerts')).j.alerts.some(x => x.recordingId === rid),
    'B12-014 an acknowledged alert leaves the open list',
  );
  ok(
    ctx.audit.read().some(e => e.type === 'recording.failure_acknowledged' && e.targetId === rid) &&
      ctx.audit.read().some(e => e.type === 'recording.failure_escalated' && e.targetId === rid),
    'B12-014 alert, escalation and acknowledgement are in the audit ledger',
  );
  // acknowledged before five minutes: no escalation
  const live2 = makeLive(ctx, ['ST001']);
  const S2 = `/api/v1/sessions/${live2.session.id}`;
  const rid2 = (await call(trTok, 'POST', `${S2}/recording/start`, {})).j;
  const id2 = rid2.recording?.id || rid2.id;
  ctx.db.t('recordings').update(id2, { state: 'interrupted', failure: 'no_chunks_for_120s' });
  R.scan();
  await call(trTok, 'POST', `${S2}/b12/recording-alerts/${id2}/ack`, {});
  ok(
    R.scan(Date.now() + 10 * 60000).escalated === 0,
    'B12-014 an acknowledged interruption is never escalated',
  );
  // unfinished after the class ended
  const live3 = makeLive(ctx, ['ST001']);
  const id3 = (await call(trTok, 'POST', `/api/v1/sessions/${live3.session.id}/recording/start`, {})).j;
  const rr = id3.recording?.id || id3.id;
  ctx.db.t('sessions').update(live3.session.id, { state: 'ended', endedAt: Date.now() - 10 * 60000 });
  ok(
    R.scan().raised === 1 &&
      /not finalized/.test(ctx.db.t('b12_rec_alerts').find(x => x.recordingId === rr).reason),
    'B12-014 a recording still open ten minutes after the class ended is alerted',
  );
  await part2(t, W);
}
async function part2(t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  // ---- B12-015 attendance corrections queue
  const live = makeLive(ctx, ['ST001', 'ST002']);
  const sid = live.session.id;
  const S = `/api/v1/sessions/${sid}`;
  const trTok = tokenFor(ctx, 'TR001');
  const lead = ctx.identity.ensure('TR001');
  const s1 = ctx.identity.ensure('ST001'),
    s2 = ctx.identity.ensure('ST002');
  for (const u of [s1, s2])
    ctx.db
      .t('attendance')
      .insert({ sessionId: sid, userId: u.id, technicalStatus: 'absent', state: 'provisional' });
  const bulk = (tok, items) => call(tok, 'POST', `${S}/b12/corrections/bulk`, { items });
  ok(
    (await bulk(st1.token, [{ userId: s1.id, to: 'present', reason: 'Was present, camera failed' }])).s ===
      403,
    'B12-015 students cannot submit corrections',
  );
  for (const [why, items] of [
    ['short reason', [{ userId: s1.id, to: 'present', reason: 'short' }]],
    ['bad status', [{ userId: s1.id, to: 'maybe', reason: 'long enough reason' }]],
    ['no record', [{ userId: 'nobody', to: 'present', reason: 'long enough reason' }]],
    [
      'duplicate',
      [
        { userId: s1.id, to: 'present', reason: 'long enough reason' },
        { userId: s1.id, to: 'late', reason: 'long enough reason' },
      ],
    ],
  ]) {
    const x = await bulk(trTok, items);
    ok(x.s === 400 && x.j.error === 'bad_item', 'B12-015 a batch with a ' + why + ' is refused as a whole');
  }
  ok(
    ctx.db.t('att_corrections').count(c => c.sessionId === sid) === 0,
    'B12-015 a refused batch leaves nothing half-submitted',
  );
  const ok1 = await bulk(trTok, [
    { userId: s1.id, to: 'present', reason: 'Was present, camera failed' },
    { userId: s2.id, to: 'excused', reason: 'Medical note supplied to office' },
  ]);
  ok(
    ok1.s === 201 &&
      ok1.j.submitted === 2 &&
      ok1.j.corrections.every(c => c.status === 'pending' && c.fromStatus === 'absent'),
    'B12-015 a batch of two corrections is submitted pending',
  );
  ok(
    ctx.db
      .t('notifications')
      .all()
      .some(
        n => n.type === 'attendance.correction.pending' && ctx.db.t('users').get(n.userId).role === 'admin',
      ),
    'B12-015 administrators are told approvals are waiting',
  );
  ok(
    (await bulk(trTok, [{ userId: s1.id, to: 'late', reason: 'Another reason entirely' }])).j.why ===
      'already_has_a_pending_correction',
    'B12-015 a second pending correction for the same person is refused',
  );
  const mine = await call(trTok, 'GET', '/api/v1/b12/corrections/mine');
  ok(
    mine.j.pending === 2 && mine.j.corrections[0].userName,
    'B12-015 “my corrections” lists what the trainer submitted',
  );
  const [c1, c2] = ok1.j.corrections;
  const wd = await call(trTok, 'POST', `${S}/b12/corrections/${c2.id}/withdraw`, {});
  ok(wd.j.correction.status === 'withdrawn', 'B12-015 a pending correction can be withdrawn');
  ok(
    (await call(trTok, 'POST', `${S}/b12/corrections/${c2.id}/withdraw`, {})).s === 409,
    'B12-015 a withdrawn one cannot be withdrawn again',
  );
  // the existing approval rule: the submitter cannot approve their own; an administrator can
  const self = await call(trTok, 'POST', `/api/v1/attendance/corrections/${c1.id}/approve`, {});
  ok(self.s >= 400, 'B12-015 the submitter cannot approve their own correction (' + self.s + ')');
  const ap = await call(adm.token, 'POST', `/api/v1/attendance/corrections/${c1.id}/approve`, {
    note: 'Checked the log',
  });
  ok(
    ap.s === 200 &&
      ctx.db.t('attendance').find(a => a.sessionId === sid && a.userId === s1.id).officialStatus ===
        'present',
    'B12-015 an administrator approves and the official attendance changes',
  );
  ok(
    ctx.b12.corrections.notifyDecisions() === 1 &&
      ctx.db
        .t('notifications')
        .all()
        .some(
          n =>
            n.userId === lead.id &&
            n.type === 'attendance.correction.decided' &&
            /approved \(Checked the log\)/.test(n.body),
        ) &&
      ctx.b12.corrections.notifyDecisions() === 0,
    'B12-015 the trainer is told the decision once, with the approver’s note',
  );
  const done = await call(trTok, 'POST', `${S}/b12/corrections/${c1.id}/withdraw`, {});
  ok(done.s === 409, 'B12-015 a decided correction cannot be withdrawn');
  const list = await call(trTok, 'GET', `${S}/b12/corrections`);
  ok(
    list.j.corrections.length === 2 &&
      list.j.corrections.some(c => c.status === 'approved' && c.decisionNote === 'Checked the log'),
    'B12-015 the class page shows decisions and notes',
  );
  // ---- B12-016 student agenda
  const A = `${S}/b12/agenda`;
  const empty = await call(st1.token, 'GET', A);
  ok(
    empty.s === 200 && empty.j.items.length === 0 && empty.j.timer === null,
    'B12-016 an empty agenda is shown as empty',
  );
  ok(
    (
      await call(trTok, 'PUT', `${S}/agenda`, {
        items: [
          { title: 'Recap', minutes: 10 },
          { title: 'New topic', minutes: 30 },
          { title: 'Quiz', minutes: 15 },
        ],
      })
    ).s === 200,
    'B12-016 setup: trainer writes the agenda',
  );
  let g = await call(st1.token, 'GET', A);
  ok(
    g.j.items.length === 3 && g.j.items.every(i => i.state === 'next') && g.j.summary.plannedMinutes === 55,
    'B12-016 before the class starts every item is “next” and 55 minutes are planned',
  );
  await call(trTok, 'POST', `${S}/agenda/a1/start`, {});
  g = await call(st1.token, 'GET', A);
  ok(
    g.j.items[0].state === 'now' &&
      g.j.items[1].state === 'next' &&
      g.j.timer?.label === 'Recap' &&
      g.j.summary.currentMinutesLeft === 10,
    'B12-016 the running item and its timer are shown (10 minutes left)',
  );
  await call(trTok, 'POST', `${S}/agenda/a1/done`, {});
  await call(trTok, 'POST', `${S}/agenda/a2/start`, {});
  g = await call(st1.token, 'GET', A);
  ok(
    g.j.items.map(i => i.state).join() === 'done,now,next' &&
      g.j.summary.done === 1 &&
      g.j.summary.completedMinutes === 10,
    'B12-016 finished, current and upcoming items are told apart',
  );
  ok(
    (await call(st1.token, 'PUT', `${S}/agenda`, { items: [] })).s === 403 &&
      (await call(tokenFor(ctx, 'ST003'), 'GET', A)).s < 500,
    'B12-016 students can read but not change the agenda',
  );
  const other = makeLive(ctx, ['ST002'], { cohortId: 'C2026-BUS' });
  ok(
    (await call(st1.token, 'GET', `/api/v1/sessions/${other.session.id}/b12/agenda`)).s === 403,
    'B12-016 a student outside the class cannot read its agenda',
  );
}
