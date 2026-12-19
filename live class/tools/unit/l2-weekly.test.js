import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, makeLive, tokenFor } from './_h.js';
import { weekBounds, cleanGoals } from '../../src/services/l2/l2-011-weekly-review.js';

const Z = 'Africa/Nairobi';
const nairobi = (y, m, d, hh = 0, mm = 0) => Date.UTC(y, m - 1, d, hh - 3, mm);

test('weekBounds runs Monday midnight to Monday midnight in Nairobi time', () => {
  const wed = nairobi(2026, 11, 11, 15);
  const { start, end } = weekBounds(wed, Z);
  assert.equal(start, nairobi(2026, 11, 9));
  assert.equal(end, nairobi(2026, 11, 16));
  assert.equal(
    weekBounds(nairobi(2026, 11, 9, 0, 0), Z).start,
    nairobi(2026, 11, 9),
    'Monday 00:00 is in its own week',
  );
  assert.equal(
    weekBounds(nairobi(2026, 11, 8, 23, 59), Z).start,
    nairobi(2026, 11, 2),
    'Sunday night belongs to the week before',
  );
  assert.equal(
    weekBounds(Date.UTC(2026, 10, 8, 22, 0), Z).start,
    nairobi(2026, 11, 9),
    'late Sunday in UTC is already Monday in Nairobi',
  );
});

test('weekBounds honours a daylight-saving change in other zones', () => {
  const ny = 'America/New_York';
  const { start, end } = weekBounds(Date.UTC(2026, 2, 5, 12), ny);
  assert.equal(end - start, 7 * 86400000 - 3600000, 'the week of the spring change is an hour short');
});

test('cleanGoals accepts whole numbers in range, null to clear, and nothing else', () => {
  const ctx = {
    HttpError: class extends Error {
      constructor(s, m, e) {
        super(m);
        this.status = s;
        this.extra = e;
      }
    },
  };
  assert.deepEqual(cleanGoals(ctx, { studyMinutes: 300, classes: null }), {
    studyMinutes: 300,
    classes: null,
  });
  assert.throws(() => cleanGoals(ctx, { studyMinutes: 90.5 }), /invalid_goal/);
  assert.throws(() => cleanGoals(ctx, { classes: 31 }), /invalid_goal/);
  assert.throws(() => cleanGoals(ctx, { hours: 3 }), /invalid_goal/);
  assert.deepEqual(cleanGoals(ctx, undefined), {});
});

test('L2-011 goals are private, validated and merge by key', () =>
  withServer(async (ctx, api) => {
    const a = tokenFor(ctx, 'ST001');
    let r = await api(a, 'GET', '/api/v1/learner/goals');
    assert.deepEqual(r.j.goals, { studyMinutes: null, classes: null, notes: null });
    r = await api(a, 'PUT', '/api/v1/learner/goals', { goals: { studyMinutes: 240 } });
    assert.equal(r.j.goals.studyMinutes, 240);
    r = await api(a, 'PUT', '/api/v1/learner/goals', { goals: { notes: 3 } });
    assert.deepEqual(r.j.goals, { studyMinutes: 240, classes: null, notes: 3 });
    r = await api(a, 'PUT', '/api/v1/learner/goals', { goals: { notes: 99 } });
    assert.equal(r.s, 400);
    r = await api(tokenFor(ctx, 'ST002'), 'GET', '/api/v1/learner/goals');
    assert.equal(r.j.goals.studyMinutes, null, 'another learner has their own');
    r = await api(tokenFor(ctx, 'TR001'), 'GET', '/api/v1/learner/goals');
    assert.ok([401, 403].includes(r.s), 'learners only');
  }));

test('L2-011 the weekly review counts this week only: classes, minutes, quizzes and notes', () =>
  withServer(async (ctx, api) => {
    const live = makeLive(ctx, ['ST001'], { minutesAgo: 20 });
    const user = live.students[0];
    const sid = live.session.id;
    ctx.db
      .t('attendance')
      .insert({ sessionId: sid, userId: user.id, official: 'present', computed: { attendedMs: 25 * 60000 } });
    const quiz = ctx.db.t('quizzes').insert({
      sessionId: sid,
      title: 'Q',
      kind: 'quiz',
      status: 'closed',
      questions: [],
      shuffle: false,
      createdBy: live.lead.id,
    });
    ctx.db.t('quiz_attempts').insert({
      quizId: quiz.id,
      sessionId: sid,
      userId: user.id,
      answers: {},
      submittedAt: Date.now(),
      score: 3,
      max: 4,
    });
    ctx.db.t('quiz_attempts').insert({
      quizId: quiz.id,
      sessionId: sid,
      userId: user.id,
      answers: {},
      submittedAt: Date.now() - 20 * 86400000,
      score: 0,
      max: 4,
    });
    const tok = tokenFor(ctx, 'ST001');
    let r = await api(tok, 'PUT', `/api/v1/learner/notes/${sid}`, { text: 'one two three four', version: 0 });
    assert.equal(r.s, 200);
    r = await api(tok, 'GET', '/api/v1/learner/week');
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.classes.scheduled, 1);
    assert.equal(r.j.classes.list[0].id, sid);
    assert.equal(r.j.quizzes.taken, 1, 'the quiz from three weeks ago is not counted');
    assert.equal(r.j.quizzes.average, 75);
    assert.deepEqual(r.j.notes, { edited: 1, words: 4 });
    assert.equal(r.j.weekEnd - r.j.weekStart, 7 * 86400000);
    r = await api(tok, 'GET', `/api/v1/learner/week?at=${Date.now() - 30 * 86400000}`);
    assert.equal(r.j.classes.scheduled, 0);
    assert.equal(r.j.quizzes.average, null);
  }));

test('L2-011 a class this week with no attendance record yet is listed, not an error', () =>
  withServer(async (ctx, api) => {
    const live = makeLive(ctx, ['ST001']);
    const r = await api(tokenFor(ctx, 'ST001'), 'GET', '/api/v1/learner/week');
    assert.equal(r.s, 200, JSON.stringify(r.j));
    const row = r.j.classes.list.find(c => c.id === live.session.id);
    assert.ok(row);
    assert.equal(row.mine, null);
    assert.equal(r.j.classes.attended, 0);
  }));
