// Known-answer tests for B9-039..B9-048 (live and chat).
import { mkClass, ended, mkAtt, HOUR } from '../lib/mk8.js';
import { isolate, past, rowOf } from '../lib/iso9.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1 } = W;
  isolate(ctx);
  const A = p => call(adm.token, 'GET', p);
  const uid = e => ctx.identity.ensure(e).id;
  const nm = e => ctx.kit.userName(uid(e));
  const chat = (s, e, text, ms, o = {}) =>
    ctx.db.t('chat').insert({
      sessionId: s.id,
      userId: uid(e),
      name: nm(e),
      role: e.startsWith('ST') ? 'student' : 'trainer',
      kind: 'msg',
      text,
      ts: s.actualStart + ms,
      ...o,
    });
  // B9-039 question ratio
  const c1 = mkClass(ctx, { title: 'Ask' });
  const s1 = ended(ctx, c1, past(5)),
    s2 = ended(ctx, c1, past(4));
  for (let i = 0; i < 12; i++)
    chat(
      s1,
      'ST001',
      i < 4 ? (i % 2 ? 'what is a router?' : 'Is this on the exam?') : 'ok thanks ' + i,
      i * 1000,
    );
  for (let i = 0; i < 10; i++) chat(s2, 'ST002', 'noted ' + i, i * 1000);
  let r = (await A('/api/v1/b9/live/question-ratio')).j;
  const q1 = rowOf(r.rows, 'questions', 4),
    q2 = rowOf(r.rows, 'flag', 'passive');
  ok(
    q1 &&
      q1.studentMessages === 12 &&
      q1.ratioPct === 33.3 &&
      q2 &&
      q2.studentMessages === 10 &&
      q2.questions === 0,
    'B9-039 4 of 12 are questions (33.3%); 10 messages with none is passive: ' + JSON.stringify(r.rows),
  );
  // B9-040 reply latency
  isolate(ctx);
  const c2 = mkClass(ctx, { title: 'Reply' });
  const s3 = ended(ctx, c2, past(5));
  chat(s3, 'ST001', 'how do I log in?', 0);
  chat(s3, 'TR001', 'use the link', 30000);
  chat(s3, 'ST002', 'what is DNS?', 60000);
  chat(s3, 'TR001', 'i will cover it', 130000);
  chat(s3, 'ST003', 'and subnetting?', 200000);
  r = (await A('/api/v1/b9/live/reply-latency')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].questions === 3 &&
      r.rows[0].medianSec === 50 &&
      r.rows[0].unanswered === 1 &&
      r.rows[0].p90Sec >= 60 &&
      r.rows[0].p90Sec <= 70,
    'B9-040 waits 30 s and 70 s (median 50), one never answered: ' + JSON.stringify(r.rows),
  );
  // B9-041 chat peak
  isolate(ctx);
  const c3 = mkClass(ctx, { title: 'Peak' });
  const s4 = ended(ctx, c3, past(5));
  [1, 2, 3, 11, 12, 13, 14, 31, 32, 33].forEach((m, i) => chat(s4, 'ST001', 'm' + i, m * 60000));
  r = (await A('/api/v1/b9/live/chat-peak')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].peakFromMin === 10 &&
      r.rows[0].peakCount === 4 &&
      r.rows[0].peakSharePct === 40,
    'B9-041 busiest window starts at minute 10 with 4 of 10 messages: ' + JSON.stringify(r.rows),
  );
  // B9-042 moderation load
  isolate(ctx);
  const c4 = mkClass(ctx, { title: 'Moderated' });
  const s5 = ended(ctx, c4, past(5));
  for (let i = 0; i < 10; i++) chat(s5, 'ST001', 'x' + i, i * 1000, { deleted: i < 3, pinned: i === 9 });
  r = (await A('/api/v1/b9/live/moderation-load')).j;
  ok(
    r.rows.length === 1 && r.rows[0].deleted === 3 && r.rows[0].deletedPct === 30 && r.rows[0].pinned === 1,
    'B9-042 3 of 10 deleted (30%), 1 pinned: ' + JSON.stringify(r.rows),
  );
  // B9-043 poll response rate
  isolate(ctx);
  const c5 = mkClass(ctx, { title: 'Polls' });
  const s6 = ended(ctx, c5, past(5));
  for (const e of ['ST001', 'ST002', 'ST003', 'ST004']) mkAtt(ctx, s6, e, 'present');
  const pLow = ctx.db.t('polls').insert({
      sessionId: s6.id,
      title: 'Low poll',
      status: 'closed',
      options: [],
      createdAt: s6.actualStart,
    }),
    pHi = ctx.db.t('polls').insert({
      sessionId: s6.id,
      title: 'High poll',
      status: 'closed',
      options: [],
      createdAt: s6.actualStart,
    });
  ctx.db.t('poll_responses').insert({ pollId: pLow.id, sessionId: s6.id, userId: uid('ST001') });
  for (const e of ['ST001', 'ST002', 'ST003'])
    ctx.db.t('poll_responses').insert({ pollId: pHi.id, sessionId: s6.id, userId: uid(e) });
  r = (await A('/api/v1/b9/live/poll-response-rate')).j;
  ok(
    r.rows.length === 1 && r.rows[0].poll === 'Low poll' && r.rows[0].ratePct === 25,
    'B9-043 only the 1-of-4 poll is below 50%: ' + JSON.stringify(r.rows),
  );
  // B9-044 poll left open
  isolate(ctx);
  const c6 = mkClass(ctx, { title: 'Forgotten' });
  const s7 = ended(ctx, c6, past(5));
  const po = ctx.db
    .t('polls')
    .insert({ sessionId: s7.id, title: 'Forgot me', status: 'open', options: [], createdAt: s7.actualStart });
  r = (await A('/api/v1/b9/live/poll-left-open')).j;
  ok(
    r.rows.length === 1 && r.rows[0].poll === 'Forgot me' && /ended/.test(r.rows[0].why),
    'B9-044 open poll in an ended class listed: ' + JSON.stringify(r.rows),
  );
  ok(
    (await call(st1.token, 'POST', '/api/v1/b9/live/poll-left-open/close', {})).s === 403,
    'B9-044 student cannot close',
  );
  const cl = await call(tr.token, 'POST', '/api/v1/b9/live/poll-left-open/close', {});
  ok(
    cl.s === 200 &&
      cl.j.result.closed === 1 &&
      ctx.db.t('polls').get(po.id).status === 'closed' &&
      (await A('/api/v1/b9/live/poll-left-open')).j.rows.length === 0,
    'B9-044 lead closes it, nothing left: ' + JSON.stringify(cl.j),
  );
  // B9-045 feedback response rate
  isolate(ctx);
  const c7 = mkClass(ctx, { title: 'Feedback' });
  const s8 = ended(ctx, c7, past(5));
  for (const e of ['ST001', 'ST002', 'ST003', 'ST004']) mkAtt(ctx, s8, e, 'present');
  ctx.db
    .t('feedback')
    .insert({ sessionId: s8.id, userId: uid('ST001'), clarity: 4, pace: 3, tech: 5, comment: '' });
  r = (await A('/api/v1/b9/live/feedback-rate')).j;
  ok(
    r.rows.length === 1 &&
      r.rows[0].ratePct === 25 &&
      r.rows[0].flag === 'too thin' &&
      r.rows[0].clarity === 4 &&
      r.rows[0].tech === 5,
    'B9-045 1 of 4 responded: ' + JSON.stringify(r.rows),
  );
  // B9-046 correlation
  isolate(ctx);
  const c8 = mkClass(ctx, { cohort: 'C2026-BUS', title: 'Corr' });
  const s9 = ended(ctx, c8, past(5));
  for (let i = 1; i <= 8; i++)
    ctx.db.t('feedback').insert({
      sessionId: s9.id,
      userId: uid('ST0' + (15 + i)),
      clarity: Math.min(5, i),
      pace: 3,
      tech: Math.min(5, i),
      comment: '',
    });
  r = (await A('/api/v1/b9/live/feedback-correlation?cohortId=C2026-BUS')).j;
  const ct = rowOf(r.rows, 'pair', 'clarity ↔ tech');
  ok(
    ct && ct.r === 1 && ct.reading === 'strong' && rowOf(r.rows, 'pair', 'clarity ↔ pace').r === null,
    'B9-046 clarity and tech move together (r = 1), constant pace has no spread: ' + JSON.stringify(r.rows),
  );
  // B9-047 repeat messages
  isolate(ctx);
  const c9 = mkClass(ctx, { title: 'Flood' });
  const s10 = ended(ctx, c9, past(5));
  for (let i = 0; i < 4; i++) chat(s10, 'ST001', 'HELLO!!', i * 10000);
  chat(s10, 'ST001', 'something else', 60000);
  chat(s10, 'ST002', 'HELLO!!', 5000);
  r = (await A('/api/v1/b9/live/repeat-messages')).j;
  ok(
    r.rows.length === 1 && r.rows[0].count === 4 && r.rows[0].name === nm('ST001'),
    'B9-047 4 identical messages in 30 s flagged, one by another person is not: ' + JSON.stringify(r.rows),
  );
  // B9-048 poll chat lift
  isolate(ctx);
  const c10 = mkClass(ctx, { title: 'Lift' });
  const s11 = ended(ctx, c10, past(5));
  const pl = ctx.db.t('polls').insert({
    sessionId: s11.id,
    title: 'Spark',
    status: 'closed',
    options: [],
    createdAt: s11.actualStart + 10 * 60000,
    openedAt: s11.actualStart + 10 * 60000,
  });
  chat(s11, 'ST001', 'b', 8 * 60000);
  for (let i = 0; i < 4; i++) chat(s11, 'ST002', 'a' + i, 10 * 60000 + 20000 * (i + 1));
  r = (await A('/api/v1/b9/live/poll-chat-lift')).j;
  ok(
    r.rows.length === 1 && r.rows[0].before === 1 && r.rows[0].after === 4 && r.rows[0].lift === 3,
    'B9-048 1 message before, 4 after → lift 3: ' + JSON.stringify(r.rows),
  );
}
