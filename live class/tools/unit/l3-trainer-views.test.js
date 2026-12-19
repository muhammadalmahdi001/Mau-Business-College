// L3-003 and L3-004: the trainer's class-level quiz review and the opt-in sharing of connection tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, makeLive, tokenFor } from './_h.js';
import { analyseQuiz, isRight } from '../../src/services/l3/l3-003-class-quiz-review.js';
import { readReport } from '../../src/services/l3/l3-004-support-net-tests.js';

const quiz = {
  id: 'q1',
  questions: [
    {
      id: 'a',
      text: 'Capital?',
      points: 1,
      correct: ['1'],
      options: [
        { id: '1', text: 'Nairobi' },
        { id: '2', text: 'Mombasa' },
        { id: '3', text: 'Kisumu' },
      ],
    },
    {
      id: 'b',
      text: 'Pick two',
      points: 2,
      correct: ['1', '2'],
      options: [
        { id: '1', text: 'x' },
        { id: '2', text: 'y' },
        { id: '3', text: 'z' },
      ],
    },
  ],
};
const at = (score, max, answers) => ({ score, max, answers, submittedAt: 1 });

test('multi-answer questions are right only when the whole set matches', () => {
  assert.equal(isRight(quiz.questions[1], ['2', '1']), true);
  assert.equal(isRight(quiz.questions[1], ['1']), false);
  assert.equal(isRight(quiz.questions[0], undefined), false);
});

test('analyseQuiz: spread, per-question rate, option counts, common wrong answer, re-teach list', () => {
  const attempts = [
    at(3, 3, { a: '1', b: ['1', '2'] }),
    at(1, 3, { a: '1', b: ['1'] }),
    at(0, 3, { a: '2', b: ['3'] }),
    at(0, 3, { a: '2' }),
    { score: 0, max: 3, answers: {} }, // not submitted: ignored
  ];
  const r = analyseQuiz(quiz, attempts);
  assert.equal(r.submitted, 4);
  assert.equal(r.average, 33.3);
  assert.equal(r.median, 16.7);
  assert.equal(r.lowest, 0);
  assert.equal(r.highest, 100);
  assert.equal(
    r.buckets.reduce((s, b) => s + b.n, 0),
    4,
  );
  assert.equal(r.buckets[9].n, 1);
  const [a, b] = r.questions;
  assert.equal(a.pctRight, 50);
  assert.deepEqual(
    a.options.map(o => o.chosen),
    [2, 2, 0],
  );
  assert.deepEqual(a.commonWrong, { id: '2', text: 'Mombasa', chosen: 2 });
  assert.equal(b.right, 1);
  assert.equal(b.blank, 1);
  assert.equal(b.pctRight, 25);
  assert.deepEqual(r.reteach, ['b']);
});

test('analyseQuiz with nobody submitted has no invented numbers', () => {
  const r = analyseQuiz(quiz, []);
  assert.equal(r.submitted, 0);
  assert.equal(r.average, null);
  assert.equal(r.questions[0].pctRight, null);
  assert.deepEqual(r.reteach, []);
});

test('readReport gives a level and a first step', () => {
  assert.equal(readReport(null).level, 'none');
  assert.equal(
    readReport({
      verdict: 'good',
      rttMs: 80,
      jitterMs: 10,
      downKbps: 5000,
      upKbps: 2000,
      candidates: { host: true, srflx: true, relay: false },
    }).level,
    'ok',
  );
  assert.equal(
    readReport({ verdict: 'fair', rttMs: 200, jitterMs: 120, downKbps: 2000, upKbps: 800 }).level,
    'watch',
  );
  assert.equal(readReport({ verdict: 'bad', downKbps: 100 }).level, 'problem');
  assert.match(
    readReport({ verdict: 'good', candidates: { host: true, srflx: false, relay: false } }).hint,
    /blocked/,
  );
});

test('server: staff see the class quiz review; learners do not', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001', 'ST002']);
    const sid = live.session.id;
    const users = ['ST001', 'ST002'].map(
      e => ctx.db.t('users').find(u => u.externalId === e) || ctx.identity.ensure(e),
    );
    const q = ctx.db.t('quizzes').insert({
      sessionId: sid,
      title: 'Check 1',
      status: 'closed',
      kind: 'quiz',
      createdAt: 1,
      questions: quiz.questions,
    });
    ctx.db.t('quiz_attempts').insert({
      quizId: q.id,
      userId: users[0].id,
      score: 3,
      max: 3,
      answers: { a: '1', b: ['1', '2'] },
      submittedAt: Date.now(),
    });
    const tr = tokenFor(ctx, 'TR001');
    const r = await call(tr, 'GET', `/api/v1/sessions/${sid}/l3/quiz-review`);
    assert.equal(r.s, 200);
    assert.equal(r.j.quizzes.length, 1);
    const z = r.j.quizzes[0];
    assert.equal(z.submitted, 1);
    assert.equal(z.learners[0].pct, 100);
    assert.ok(
      z.notSubmitted.some(x => x.id === users[1].id),
      'the learner who did not submit is listed for staff',
    );
    assert.equal(
      (await call(tokenFor(ctx, 'ST001'), 'GET', `/api/v1/sessions/${sid}/l3/quiz-review`)).s,
      403,
    );
  });
});

test('server: connection tests reach staff only when the learner switches sharing on, and stop when it is off', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001', 'ST002']);
    const sid = live.session.id;
    const st1 = tokenFor(ctx, 'ST001');
    const st2 = tokenFor(ctx, 'ST002');
    const tr = tokenFor(ctx, 'TR001');
    const rep = {
      rttMs: 900,
      jitterMs: 30,
      downKbps: 200,
      upKbps: 100,
      verdict: 'bad',
      effectiveType: '3g',
      candidates: { host: true, srflx: true, relay: false },
    };
    await call(st1, 'POST', '/api/v1/learner/net/report', rep);
    await call(st2, 'POST', '/api/v1/learner/net/report', {
      ...rep,
      verdict: 'good',
      rttMs: 60,
      downKbps: 8000,
      upKbps: 3000,
    });

    assert.equal(
      (await call(st1, 'GET', '/api/v1/learner/net/share')).j.sharing,
      false,
      'private by default',
    );
    const none = await call(tr, 'GET', `/api/v1/sessions/${sid}/l3/net-tests`);
    assert.equal(none.j.sharing, 0);
    assert.equal(none.j.notSharing, ctx.kit.rosterOf(live.session).length);

    assert.equal((await call(st1, 'PUT', '/api/v1/learner/net/share', { sharing: true })).j.sharing, true);
    const one = await call(tr, 'GET', `/api/v1/sessions/${sid}/l3/net-tests`);
    assert.equal(one.j.sharing, 1);
    assert.equal(one.j.learners[0].level, 'problem');
    assert.equal(one.j.learners.length, 1, 'the learner who did not share is not shown');

    await call(st1, 'PUT', '/api/v1/learner/net/share', { sharing: false });
    assert.equal((await call(tr, 'GET', `/api/v1/sessions/${sid}/l3/net-tests`)).j.sharing, 0);
    assert.equal((await call(st1, 'GET', `/api/v1/sessions/${sid}/l3/net-tests`)).s, 403);
    assert.equal(
      (await call(tr, 'PUT', '/api/v1/learner/net/share', { sharing: true })).s,
      403,
      'only learners set their own switch',
    );
  });
});
