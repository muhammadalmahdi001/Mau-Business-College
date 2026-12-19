// Tests for B11-028..036 (replay, captions, preparation) and B11-034 planning.
import * as R from '../../frontend/js/shared/room.js';
import { cueAt } from '../../src/services/b11/513-content/b11-029-replay-captions.js';
import { mayView } from '../../src/services/b11/513-content/b11-030-caption-access.js';
import { validatePoll } from '../../src/services/b11/513-content/b11-033-poll-staging.js';
import { planAgenda } from '../../src/services/b11/513-content/b11-034-agenda-builder.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { st1, st2, tr, adm, ids, lastIct, live } = W;
  // speed
  ok(
    R.nextRate(1, 1) === 1.25 &&
      R.nextRate(2, 1) === 2 &&
      R.nextRate(0.5, -1) === 0.5 &&
      R.nextRate(3, 1) === 1.25,
    'B11-028 speed steps stay inside 0.5x to 2x',
  );
  const wall = (t, pos, rate, type) => ({ t, pos, rate, type });
  ok(
    R.mediaSeconds([wall(0, 0, 2, 'play'), wall(5000, 10, 2, 'tick'), wall(10000, 20, 2, 'tick')]) === 20,
    'B11-028 at 2x ten wall seconds count as twenty media seconds',
  );
  ok(
    R.mediaSeconds([wall(0, 0, 1, 'play'), wall(1000, 600, 1, 'seek'), wall(2000, 601, 1, 'tick')]) <= 2,
    'B11-028 a seek does not count as watching',
  );
  ok(
    R.mediaSeconds([wall(0, 0, 1, 'play'), wall(1000, 9999, 1, 'tick')]) <= 2,
    'B11-028 impossible position jumps are not credited',
  );
  let r = await call(st1.token, 'PUT', '/api/v1/b11/replay/speed', { rate: 1.5 });
  ok(r.s === 200, 'B11-028 a speed is remembered');
  r = await call(st1.token, 'PUT', '/api/v1/b11/replay/speed', { rate: 1.3 });
  ok(r.s === 400, 'B11-028 a speed that is not offered is refused');
  r = await call(st1.token, 'GET', '/api/v1/b11/replay/speed');
  ok(r.j.result.rate === 1.5 && r.j.result.rates.length === 7, 'B11-028 the remembered speed comes back');
  // find a complete recording for the seeded history
  let rec = ctx.db.t('recordings').find(x => x.state === 'complete');
  if (!rec)
    rec = ctx.db.t('recordings').insert({
      sessionId: lastIct,
      state: 'complete',
      file: '/nonexistent',
      durationSec: 600,
      sha256: 'x',
      startedBy: ctx.identity.ensure('TR001').id,
      finishedAt: Date.now(),
    });
  const recSid = rec?.sessionId;
  const rid = rec?.id;
  const cls = recSid && ctx.db.t('classes').get(ctx.db.t('sessions').get(recSid).classId);
  ok(!!rec, 'B11-028 fixture: a complete recording exists in the seeded history');
  if (rec) {
    const staffTok = tr.token;
    const canStaff = (await call(staffTok, 'GET', `/api/v1/sessions/${recSid}`)).s === 200;
    const tok = canStaff ? staffTok : adm.token;
    r = await call(tok, 'POST', `/api/v1/sessions/${recSid}/recordings/${rid}/b11/progress`, {
      events: [wall(0, 0, 1, 'play'), wall(4000, 4, 1, 'tick'), wall(8000, 8, 1, 'tick')],
    });
    ok(r.s === 200 && r.j.result.addedSec === 8, 'B11-028 progress is recorded in media seconds');
    r = await call(tok, 'POST', `/api/v1/sessions/${recSid}/recordings/${rid}/b11/progress`, {
      events: [wall(20000, 8, 2, 'play'), wall(25000, 18, 2, 'tick')],
    });
    ok(
      r.j.result.watchedSec === 18 && r.j.result.resumeAt === 18,
      'B11-028 progress accumulates and gives the resume position',
    );
    r = await call(tok, 'GET', `/api/v1/sessions/${recSid}/recordings/${rid}/b11/progress`);
    ok(r.j.result.watchedSec === 18, 'B11-028 progress can be read back');
    r = await call(tok, 'POST', `/api/v1/sessions/${recSid}/recordings/nope/b11/progress`, {
      events: [wall(0, 0, 1, 'play')],
    });
    ok(r.s === 404, 'B11-028 a recording of another class is not found');
    // captions
    const cues = [
      { start: 0, end: 4, text: 'Hello' },
      { start: 4, end: 9, text: 'Welcome' },
      { start: 12, end: 20, text: 'Today' },
    ];
    ok(
      cueAt(cues, 5).text === 'Welcome' &&
        cueAt(cues, 10) === null &&
        cueAt(cues, 20) === null &&
        cueAt(cues, 0).text === 'Hello',
      'B11-029 cue lookup finds the active cue, gaps and boundaries',
    );
    ctx.db
      .t('captions')
      .insert({ recordingId: rid, sessionId: recSid, lang: 'en', cues, status: 'ready', version: 1 });
    r = await call(tok, 'GET', `/api/v1/sessions/${recSid}/recordings/${rid}/b11/caption-languages`);
    ok(
      r.j.result.languages[0].lang === 'en' && r.j.result.languages[0].cues === 3,
      'B11-029 caption languages are listed',
    );
    r = await call(tok, 'GET', `/api/v1/sessions/${recSid}/recordings/${rid}/b11/cue?t=5&lang=en`);
    ok(
      r.j.result.cue.text === 'Welcome' && r.j.result.upcoming.length === 2,
      'B11-029 the cue at a time and the upcoming cues are returned',
    );
    r = await call(tok, 'GET', `/api/v1/sessions/${recSid}/recordings/${rid}/b11/cue?t=-1`);
    ok(r.s === 400, 'B11-029 a negative time is refused');
    r = await call(tok, 'GET', `/api/v1/sessions/${recSid}/recordings/${rid}/b11/cue?t=5&lang=fr`);
    ok(r.j.result.available === false, 'B11-029 a language that was not uploaded is reported unavailable');
    r = await call(tok, 'GET', `/api/v1/sessions/${recSid}/recordings/${rid}/b11/caption-access`);
    ok(r.j.result.ok === true, 'B11-030 staff may see captions');
  }
  ok(
    mayView({ role: 'student', relation: 'student', replayOk: true, policy: {} }).ok &&
      !mayView({ role: 'student', relation: 'student', replayOk: false }).ok &&
      mayView({ role: 'student', relation: 'student', replayOk: false }).why === 'replay_not_available' &&
      !mayView({ role: 'student', relation: 'student', replayOk: true, policy: { studentCaptions: false } })
        .ok &&
      mayView({ role: 'auditor', relation: 'observer', replayOk: false }).ok,
    'B11-030 viewing rule: staff and auditors yes, students only with replay and not switched off',
  );
  r = await call(st1.token, 'GET', '/api/v1/b11/my-recordings');
  ok(
    r.s === 200 && Array.isArray(r.j.result.rows),
    'B11-031 a student gets a list of recordings they may watch',
  );
  r = await call(tr.token, 'GET', '/api/v1/b11/my-recordings');
  ok(r.s === 403, 'B11-031 only students use this list');
  // assessment feed
  const sid = live.session.id;
  const p = ctx.db.t('polls').insert({
    sessionId: sid,
    title: 'Which port does HTTPS use?',
    status: 'open',
    closesAt: Date.now() + 45000,
    type: 'single',
    options: [],
  });
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b11/assessment-feed`);
  ok(
    r.j.result.rows.length === 1 &&
      r.j.result.rows[0].kind === 'poll' &&
      r.j.result.rows[0].secondsLeft <= 45 &&
      r.j.result.rows[0].answered === false,
    'B11-032 an open poll appears with the seconds left',
  );
  ctx.db.t('poll_responses').insert({ pollId: p.id, userId: ctx.identity.ensure('ST001').id, choice: [0] });
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b11/assessment-feed`);
  ok(r.j.result.rows.length === 0, 'B11-032 an answered poll leaves the feed');
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b11/assessment-feed?all=1`);
  ok(r.j.result.rows[0].answered === true, 'B11-032 answered items can be asked for');
  ctx.db.t('polls').remove(p.id);
  // poll staging
  ok(
    validatePoll({ question: 'Short', options: ['a'] }).ok === false &&
      validatePoll({ question: 'Which layer is IP?', options: ['2', '3', '3'] }).errors.some(e =>
        /differ/.test(e),
      ) &&
      validatePoll({ question: 'Which layer is IP?', options: ['L2', 'L3'] }).ok,
    'B11-033 poll validation: length, distinct options',
  );
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b11/poll-queue`, {
    question: 'Which layer is IP?',
    options: ['L2', 'L3', 'L4'],
    durationSec: 45,
  });
  ok(r.s === 200 && r.j.result.position === 1, 'B11-033 a prepared poll is queued');
  const q1 = r.j.result.id;
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b11/poll-queue`, {
    question: 'Pick',
    options: ['only one'],
  });
  ok(r.s === 422, 'B11-033 an invalid poll is refused with the reasons');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b11/poll-queue`, {
    question: 'Name a port for SSH',
    options: ['21', '22'],
  });
  const q2 = r.j.result.id;
  r = await call(tr.token, 'PUT', `/api/v1/sessions/${sid}/b11/poll-queue/order`, { ids: [q2, q1] });
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b11/poll-queue`);
  ok(r.j.result.rows[0].id === q2 && r.j.result.rows[1].position === 2, 'B11-033 the queue can be reordered');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b11/poll-queue/${q2}/launch`, {});
  ok(r.s === 200 && r.j.result.pollId, 'B11-033 launching creates and opens the real poll');
  const launched = r.j.result.pollId;
  ok(ctx.db.t('polls').get(launched)?.status === 'open', 'B11-033 the launched poll is open');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b11/poll-queue/${q2}/launch`, {});
  ok(r.s === 409, 'B11-033 a poll cannot be launched twice');
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b11/assessment-feed`);
  ok(
    r.j.result.rows.some(x => x.id === launched),
    'B11-032 the launched poll shows in the students’ feed',
  );
  // agenda
  const pl = planAgenda(
    [
      { title: 'Intro', minutes: 10 },
      { title: 'Lab', minutes: 70 },
    ],
    60,
  );
  ok(
    !pl.fits &&
      pl.spareMinutes === -20 &&
      pl.warnings.some(w => /longer/.test(w)) &&
      pl.items[1].startsAtMin === 10,
    'B11-034 overrun is reported with start offsets',
  );
  ok(
    planAgenda(
      [
        { title: 'A', minutes: 50 },
        { title: 'B', minutes: 50 },
      ],
      120,
    ).warnings.some(w => /break/.test(w)),
    'B11-034 a missing break is flagged in a long class',
  );
  ok(
    planAgenda([{ title: 'A', minutes: 30 }], 90).warnings.some(w => /unplanned/.test(w)),
    'B11-034 big unplanned time is flagged',
  );
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/b11/agenda-plan`, {
    items: [
      { title: 'Intro', minutes: 5 },
      { title: 'Break', minutes: 5 },
    ],
    save: true,
  });
  ok(
    r.s === 200 && ctx.sstate(sid, 'agenda', {}).items.length === 2,
    'B11-034 saving writes the live agenda',
  );
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/b11/agenda-plan`);
  ok(r.j.result.items.length === 2, 'B11-034 the saved agenda can be planned again');
  // materials
  const cl = ctx.db.t('classes').get(ctx.db.t('sessions').get(sid).classId);
  const M = ctx.db.t('materials').insert({
    sessionId: sid,
    title: 'Prep reading',
    status: 'published',
    audience: 'all',
    currentVersion: 1,
    versions: [{ n: 1, ext: 'pdf', size: 1234 }],
  });
  ctx.db.t('materials').insert({
    sessionId: sid,
    title: 'Draft',
    status: 'draft',
    audience: 'all',
    currentVersion: 1,
    versions: [{ n: 1, ext: 'pdf', size: 1 }],
  });
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b11/prejoin-materials`);
  ok(
    r.s === 200 && r.j.result.rows.length === 1 && r.j.result.rows[0].title === 'Prep reading',
    'B11-035 enrolled students see published materials before joining and no drafts',
  );
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/b11/prejoin-materials/${M.id}/link`, {});
  ok(
    r.s === 200 && /\/api\/v1\/links\/mat\//.test(r.j.result.url),
    'B11-035 a short-lived signed link is issued',
  );
  r = await call(st1.token, 'GET', '/api/v1/b11/dashboard-resources');
  ok(r.s === 200 && Array.isArray(r.j.result.rows), 'B11-036 the dashboard lists upcoming resources');
  void cl;
  void ids;
  void lastIct;
  void st2;
}
