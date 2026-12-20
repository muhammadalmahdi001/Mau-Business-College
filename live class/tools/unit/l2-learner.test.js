// L2 learner services (L2-001 to L2-008), run against a real booted server on a temp data folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, makeLive, tokenFor } from './_h.js';
import { seedHistory } from '../lib/seed.js';
import { extractDefinitions } from '../../src/services/l2/l2-005-study-sheet.js';
import { reviewQuestions } from '../../src/services/l2/l2-006-quiz-review.js';
import { weekdayPattern } from '../../src/services/l2/l2-007-learner-progress.js';
import { recordingOffsets } from '../../src/services/l2/l2-009-class-transcript.js';
import { badgeCatalogue } from '../../src/services/l2/l2-008-achievements.js';
import { cleanPrefs, DEFAULT_PREFS } from '../../src/services/l2/l2-003-learner-prefs.js';

const ictStudent = ctx => ctx.portal.cohortMembers('C2026-ICT')[0];
const sstate = (ctx, sid, key, v) => ctx.db.t('sstate').insert({ id: `${sid}:${key}`, v });

test('L2-001 public limits are readable without signing in and match the server', () =>
  withServer(async (ctx, api) => {
    const r = await api(null, 'GET', '/api/v1/public/limits');
    assert.equal(r.s, 200);
    assert.equal(r.j.hardLimit, ctx.cfg.hardLimit);
    assert.ok(r.j.maxParticipants >= 1 && r.j.maxParticipants <= r.j.hardLimit);
  }));

test('L2-002 hub returns standing per cohort without the per-class list, and lists an open quiz as a to-do', () =>
  withServer(async (ctx, api) => {
    seedHistory(ctx);
    const ext = ictStudent(ctx);
    const live = makeLive(ctx, [ext]);
    const quiz = ctx.db.t('quizzes').insert({
      sessionId: live.session.id,
      title: 'Open quiz',
      kind: 'quiz',
      status: 'open',
      timeLimitSec: 300,
      shuffle: false,
      createdBy: live.lead.id,
      questions: [
        {
          id: 'q1',
          text: 'Q?',
          type: 'single',
          options: [
            { id: 'o1', text: 'a' },
            { id: 'o2', text: 'b' },
          ],
          correct: ['o1'],
          points: 1,
        },
      ],
    });
    const r = await api(tokenFor(ctx, ext), 'GET', '/api/v1/learner/hub');
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.ok(Array.isArray(r.j.standings) && r.j.standings.length >= 1);
    const st = r.j.standings.find(s => s.cohortId === 'C2026-ICT');
    assert.ok(st, 'ICT standing present');
    assert.equal(st.perClass, undefined);
    assert.ok(['on track', 'at risk', 'cannot reach target', 'no data'].includes(st.state));
    assert.equal(st.minPct, 80);
    const todo = r.j.todo.find(t => t.kind === 'quiz' && t.quizId === quiz.id);
    assert.ok(todo, 'open quiz is a to-do');
    assert.equal(todo.started, false);
  }));

test('L2-002 hub is for learners only', () =>
  withServer(async (ctx, api) => {
    const r = await api(tokenFor(ctx, 'TR001'), 'GET', '/api/v1/learner/hub');
    assert.ok([401, 403].includes(r.s), 'status ' + r.s);
  }));

test('L2-003 preferences: defaults, valid update, rejected keys, reset, separate per person', () =>
  withServer(async (ctx, api) => {
    const [a, b] = ctx.portal.cohortMembers('C2026-ICT');
    const ta = tokenFor(ctx, a);
    const tb = tokenFor(ctx, b);
    let r = await api(ta, 'GET', '/api/v1/learner/prefs');
    assert.equal(r.s, 200);
    assert.deepEqual(r.j.prefs, DEFAULT_PREFS);
    r = await api(ta, 'PUT', '/api/v1/learner/prefs', {
      prefs: { theme: 'dark', captions: true, reminderLead: 30 },
    });
    assert.equal(r.s, 200);
    assert.equal(r.j.prefs.theme, 'dark');
    assert.equal(r.j.prefs.captions, true);
    assert.equal(r.j.prefs.reminderLead, 30);
    r = await api(ta, 'PUT', '/api/v1/learner/prefs', { prefs: { theme: 'neon', hacker: 1 } });
    assert.equal(r.s, 400);
    assert.deepEqual(r.j.extra?.keys ?? r.j.keys, ['theme', 'hacker']);
    r = await api(tb, 'GET', '/api/v1/learner/prefs');
    assert.equal(r.j.prefs.theme, 'auto', 'other learner unaffected');
    r = await api(ta, 'DELETE', '/api/v1/learner/prefs');
    assert.equal(r.s, 200);
    r = await api(ta, 'GET', '/api/v1/learner/prefs');
    assert.equal(r.j.prefs.theme, 'auto');
  }));

test('L2-003 cleanPrefs accepts only known keys with known values', () => {
  const ctx = {
    HttpError: class extends Error {
      constructor(s, m, e) {
        super(m);
        this.status = s;
        this.extra = e;
      }
    },
  };
  assert.deepEqual(cleanPrefs(ctx, { dataSaver: 'on', focusMode: true }), {
    dataSaver: 'on',
    focusMode: true,
  });
  assert.throws(() => cleanPrefs(ctx, { focusMode: 'yes' }), /invalid_preferences/);
  assert.throws(() => cleanPrefs(ctx, { reminderLead: 7 }), /invalid_preferences/);
  assert.deepEqual(cleanPrefs(ctx, undefined), {});
});

test('L2-004 notes: create, conflict on a stale version, tags and marks cleaned, list, search, delete', () =>
  withServer(async (ctx, api) => {
    const live = makeLive(ctx, ['ST001']);
    const tok = tokenFor(ctx, 'ST001');
    const sid = live.session.id;
    let r = await api(tok, 'GET', `/api/v1/learner/notes/${sid}`);
    assert.equal(r.s, 200);
    assert.equal(r.j.version, 0);
    assert.equal(r.j.text, '');
    r = await api(tok, 'PUT', `/api/v1/learner/notes/${sid}`, {
      text: 'Gross profit is sales minus cost of sales.',
      version: 0,
      tags: ['Accounting!', 'accounting', 'exam prep'],
      marks: [
        { t: 90.04, text: 'ledger example', recId: 'rec1' },
        { t: 12, text: 'intro' },
        { t: 'x', text: 'bad' },
      ],
    });
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.version, 1);
    assert.deepEqual(r.j.tags, ['accounting', 'examprep']);
    assert.deepEqual(
      r.j.marks.map(m => m.t),
      [12, 90],
    );
    r = await api(tok, 'PUT', `/api/v1/learner/notes/${sid}`, {
      text: 'overwrite from a stale tab',
      version: 0,
    });
    assert.equal(r.s, 409);
    assert.equal((r.j.extra || r.j).current, 1);
    r = await api(tok, 'PUT', `/api/v1/learner/notes/${sid}`, {
      text: 'Gross profit is sales minus cost of sales. Net profit comes after expenses.',
      version: 1,
      pinned: true,
    });
    assert.equal(r.j.version, 2);
    assert.equal(r.j.pinned, true);
    assert.equal(r.j.tags.length, 2, 'tags kept when not sent');
    r = await api(tok, 'GET', '/api/v1/learner/notes?q=net%20profit');
    assert.equal(r.j.total, 1);
    assert.ok(r.j.notes[0].snippet.startsWith('Gross profit'));
    assert.equal(r.j.notes[0].marks, 2);
    r = await api(tok, 'GET', '/api/v1/learner/notes?q=zzz');
    assert.equal(r.j.total, 0);
    r = await api(tok, 'GET', '/api/v1/learner/notes?tag=accounting');
    assert.equal(r.j.total, 1);
    r = await api(tok, 'GET', '/api/v1/learner/notes-export');
    assert.equal(r.j.notes.length, 1);
    r = await api(tok, 'DELETE', `/api/v1/learner/notes/${sid}`);
    assert.equal(r.j.deleted, true);
    r = await api(tok, 'GET', '/api/v1/learner/notes');
    assert.equal(r.j.total, 0);
  }));

test('L2-004 a learner cannot read or write notes for a class they cannot see', () =>
  withServer(async (ctx, api) => {
    const live = makeLive(ctx, ['ST001'], { cohortId: 'C2026-ICT' });
    const busOnly = ctx.portal
      .cohortMembers('C2026-BUS')
      .find(e => !ctx.portal.cohortMembers('C2026-ICT').includes(e));
    const tok = tokenFor(ctx, busOnly);
    let r = await api(tok, 'GET', `/api/v1/learner/notes/${live.session.id}`);
    assert.equal(r.s, 404);
    r = await api(tok, 'PUT', `/api/v1/learner/notes/${live.session.id}`, { text: 'x', version: 0 });
    assert.equal(r.s, 404);
  }));

test('L2-004 a note over the size limit is refused with the limit stated', () =>
  withServer(async (ctx, api) => {
    const live = makeLive(ctx, ['ST001']);
    const r = await api(tokenFor(ctx, 'ST001'), 'PUT', `/api/v1/learner/notes/${live.session.id}`, {
      text: 'a'.repeat(50001),
      version: 0,
    });
    assert.equal(r.s, 413);
  }));

test('L2-005 study sheet shows covered outcomes, definitions from shared notes, own quiz marks', () =>
  withServer(async (ctx, api) => {
    const live = makeLive(ctx, ['ST001']);
    const sid = live.session.id;
    ctx.db
      .t('classes')
      .update(live.cls.id, { outcomes: ['Explain double entry', 'Prepare a trial balance'] });
    sstate(ctx, sid, 'outcomes', { done: [0] });
    sstate(ctx, sid, 'sharednotes', {
      text: 'Asset: something the business owns.\nA ledger is a book of accounts.\nWe went home early.',
      version: 3,
    });
    const quiz = ctx.db.t('quizzes').insert({
      sessionId: sid,
      title: 'Check',
      kind: 'quiz',
      status: 'closed',
      questions: [],
      shuffle: false,
      createdBy: live.lead.id,
    });
    ctx.db.t('quiz_attempts').insert({
      quizId: quiz.id,
      sessionId: sid,
      userId: live.students[0].id,
      answers: {},
      submittedAt: Date.now(),
      score: 3,
      max: 4,
    });
    const r = await api(tokenFor(ctx, 'ST001'), 'GET', `/api/v1/learner/sessions/${sid}/study`);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.deepEqual(
      r.j.outcomes.map(o => o.covered),
      [true, false],
    );
    assert.deepEqual(
      r.j.glossary.map(g => g.term),
      ['Asset', 'Ledger'],
    );
    assert.equal(r.j.quizzes[0].score, 3);
    assert.equal(r.j.sharedNotes.version, 3);
  }));

test('extractDefinitions handles colon, dash and "is" forms and skips chatter', () => {
  const out = extractDefinitions(
    [
      '1. Liability - an amount the business owes to others.',
      "* Equity: the owner's claim on the assets.",
      'This is not a term.',
      "Depreciation is the spreading of an asset's cost over its life.",
      'It is late.',
      'Liability: duplicate that must not repeat.',
    ].join('\n'),
  );
  assert.deepEqual(
    out.map(d => d.term),
    ['Depreciation', 'Equity', 'Liability'],
  );
  assert.ok(out.every(d => d.definition.endsWith('.')));
  assert.deepEqual(extractDefinitions(''), []);
});

test('L2-006 review is held back until the quiz is closed, then shows the right answers', () =>
  withServer(async (ctx, api) => {
    const live = makeLive(ctx, ['ST001']);
    const sid = live.session.id;
    const quiz = ctx.db.t('quizzes').insert({
      sessionId: sid,
      title: 'Unit check',
      kind: 'quiz',
      status: 'open',
      shuffle: false,
      createdBy: live.lead.id,
      questions: [
        {
          id: 'q1',
          text: 'One',
          type: 'single',
          options: [
            { id: 'o1', text: 'a' },
            { id: 'o2', text: 'b' },
          ],
          correct: ['o2'],
          points: 2,
        },
        {
          id: 'q2',
          text: 'Two',
          type: 'multiple',
          options: [
            { id: 'o1', text: 'a' },
            { id: 'o2', text: 'b' },
            { id: 'o3', text: 'c' },
          ],
          correct: ['o1', 'o3'],
          points: 3,
        },
      ],
    });
    ctx.db.t('quiz_attempts').insert({
      quizId: quiz.id,
      sessionId: sid,
      userId: live.students[0].id,
      answers: { q1: 'o2', q2: ['o1'] },
      submittedAt: Date.now(),
      score: 2,
      max: 5,
      receipt: 'QZ-ABC123',
    });
    const tok = tokenFor(ctx, 'ST001');
    let r = await api(tok, 'GET', '/api/v1/learner/quizzes');
    assert.equal(r.s, 200);
    assert.equal(r.j.history.length, 1);
    assert.equal(r.j.history[0].reviewable, false);
    assert.equal(r.j.history[0].pct, 40);
    r = await api(tok, 'GET', `/api/v1/learner/quizzes/${quiz.id}/review`);
    assert.equal(r.s, 409);
    ctx.db.t('quizzes').update(quiz.id, { status: 'closed' });
    r = await api(tok, 'GET', `/api/v1/learner/quizzes/${quiz.id}/review`);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.deepEqual(
      r.j.questions.map(q => q.isCorrect),
      [true, false],
    );
    assert.equal(r.j.questions[1].options.find(o => o.id === 'o3').correct, true);
    assert.equal(r.j.classStats, null, 'fewer than five submissions: no class figures');
  }));

test('reviewQuestions scores multiple-choice as exact set match and reports unanswered questions', () => {
  const quiz = {
    questions: [
      {
        id: 'q1',
        text: 'x',
        type: 'multiple',
        points: 2,
        options: [
          { id: 'a', text: 'A' },
          { id: 'b', text: 'B' },
        ],
        correct: ['a', 'b'],
      },
      {
        id: 'q2',
        text: 'y',
        type: 'single',
        points: 1,
        options: [
          { id: 'a', text: 'A' },
          { id: 'b', text: 'B' },
        ],
        correct: ['a'],
      },
    ],
  };
  const out = reviewQuestions(quiz, { q1: ['b', 'a'] });
  assert.equal(out[0].isCorrect, true);
  assert.equal(out[0].earned, 2);
  assert.equal(out[1].answered, false);
  assert.equal(out[1].earned, 0);
});

test('L2-006 an open quiz not yet taken is offered, and one already submitted is not', () =>
  withServer(async (ctx, api) => {
    const live = makeLive(ctx, ['ST001']);
    const mk = title =>
      ctx.db.t('quizzes').insert({
        sessionId: live.session.id,
        title,
        kind: 'quiz',
        status: 'open',
        shuffle: false,
        createdBy: live.lead.id,
        questions: [
          {
            id: 'q1',
            text: 'Q',
            type: 'single',
            options: [
              { id: 'o1', text: 'a' },
              { id: 'o2', text: 'b' },
            ],
            correct: ['o1'],
            points: 1,
          },
        ],
      });
    const a = mk('Taken');
    const b = mk('Not taken');
    ctx.db.t('quiz_attempts').insert({
      quizId: a.id,
      sessionId: live.session.id,
      userId: live.students[0].id,
      answers: {},
      submittedAt: Date.now(),
      score: 1,
      max: 1,
    });
    const r = await api(tokenFor(ctx, 'ST001'), 'GET', '/api/v1/learner/quizzes');
    assert.deepEqual(
      r.j.available.map(x => x.quizId),
      [b.id],
    );
  }));

test('L2-007 progress lists each class with lateness and a seven-day weekday pattern', () =>
  withServer(async (ctx, api) => {
    seedHistory(ctx);
    const r = await api(tokenFor(ctx, ictStudent(ctx)), 'GET', '/api/v1/learner/progress');
    assert.equal(r.s, 200, JSON.stringify(r.j));
    const c = r.j.cohorts.find(x => x.cohortId === 'C2026-ICT');
    assert.ok(c.perClass.length >= 1);
    assert.equal(c.weekdays.length, 7);
    assert.equal(
      c.weekdays.reduce((s, d) => s + d.counted, 0),
      c.perClass.length,
    );
    assert.ok(c.perClass.every(p => p.sessionId && p.status && 'lateMin' in p));
    assert.ok(c.attended <= c.counted);
  }));

test('weekdayPattern groups by weekday in the college time zone', () => {
  const monday = Date.UTC(2026, 10, 9, 7, 0);
  const out = weekdayPattern([
    { date: monday, status: 'present' },
    { date: monday + 7 * 86400000, status: 'absent' },
    { date: monday + 86400000, status: 'late' },
  ]);
  const mon = out.find(d => d.day === 'Mon');
  assert.equal(mon.counted, 2);
  assert.equal(mon.attended, 1);
  assert.equal(mon.pct, 50);
  assert.equal(out.find(d => d.day === 'Tue').pct, 100);
  assert.equal(out.find(d => d.day === 'Sun').pct, null);
});

test('L2-008 achievements show the catalogue, earned badges and streak progress', () =>
  withServer(async (ctx, api) => {
    seedHistory(ctx);
    const ext = ictStudent(ctx);
    const user = ctx.identity.ensure(ext);
    ctx.db.t('b3_badges').insert({ userId: user.id, badge: 'first_answer', key: 'fa:test', ref: 'x' });
    const r = await api(tokenFor(ctx, ext), 'GET', '/api/v1/learner/achievements');
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.equal(r.j.total, 5);
    const first = r.j.catalogue.find(b => b.id === 'first_answer');
    assert.equal(first.earned, true);
    assert.equal(r.j.earnedCount, 1);
    const streak = r.j.catalogue.find(b => b.id === 'streak_a');
    assert.ok(streak.value <= streak.target);
    assert.equal(r.j.leaderboardVisible, false);
  }));

test('badgeCatalogue words the streak targets from the configuration', () => {
  const c = badgeCatalogue({ streakA: 3, streakB: 7, topMinPresent: 6 });
  assert.equal(c.find(b => b.id === 'streak_a').how, 'Attend 3 classes in a row.');
  assert.equal(c.find(b => b.id === 'streak_b').target, 7);
  assert.match(c.find(b => b.id === 'top_participant').how, /6 or more/);
});

test('L2-009 transcript: only after the class, lines in time order, recording offset included', () =>
  withServer(async (ctx, api) => {
    const live = makeLive(ctx, ['ST001']);
    const sid = live.session.id;
    const tok = tokenFor(ctx, 'ST001');
    let r = await api(tok, 'GET', `/api/v1/learner/sessions/${sid}/transcript`);
    assert.equal(r.s, 409, 'a live class has no finished transcript yet');
    const start = Date.now() - 3600000;
    ctx.db.t('sessions').update(sid, { status: 'ended', actualStart: start });
    ctx.db.t('b3_caption_lines').insert({ sessionId: sid, text: 'second', lang: 'en', ts: 2, tRel: 30 });
    ctx.db.t('b3_caption_lines').insert({ sessionId: sid, text: 'first', lang: 'en', ts: 1, tRel: 5 });
    ctx.db.t('recordings').insert({ sessionId: sid, state: 'complete', startedAt: start + 4000 });
    r = await api(tok, 'GET', `/api/v1/learner/sessions/${sid}/transcript`);
    assert.equal(r.s, 200, JSON.stringify(r.j));
    assert.deepEqual(
      r.j.lines.map(l => l.text),
      ['first', 'second'],
    );
    assert.equal(r.j.recordings[0].offsetSec, 4);
    assert.equal(r.j.truncated, false);
  }));

test('recordingOffsets is zero when the class start is unknown', () => {
  assert.deepEqual(recordingOffsets({}, [{ id: 'r1', startedAt: 5000 }]), [{ id: 'r1', offsetSec: 0 }]);
  assert.deepEqual(recordingOffsets({ actualStart: 1000 }, [{ id: 'r2', startedAt: 3500 }]), [
    { id: 'r2', offsetSec: 2.5 },
  ]);
});
