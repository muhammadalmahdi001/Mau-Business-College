import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../frontend/js/learn/lib/troubleshoot.js';

test('every topic is a well-formed tree: no dead ends, loops or unreachable nodes', () => {
  for (const t of F.TOPICS) assert.deepEqual(F.validate(t), [], t.id);
  assert.ok(F.TOPICS.length >= 8);
  assert.equal(new Set(F.TOPICS.map(t => t.id)).size, F.TOPICS.length, 'topic ids are unique');
});

test('every action link points at a screen that exists in the app', () => {
  const known = [
    '#/ready',
    '#/schedule',
    '#/attendance',
    '#/connection',
    '#/preferences',
    '#/offline',
    '#/quizzes',
    '#/progress',
    '#/replays',
  ];
  for (const t of F.TOPICS)
    for (const n of Object.values(t.nodes))
      for (const a of n.actions || []) assert.ok(known.includes(a.href), `${t.id}: ${a.href}`);
});

test('validate catches a broken tree', () => {
  const bad = {
    id: 'bad',
    start: 'a',
    nodes: {
      a: {
        ask: 'q',
        answers: [
          { label: 'x', next: 'b' },
          { label: 'y', next: 'zzz' },
        ],
      },
      b: {
        ask: 'again',
        answers: [
          { label: 'p', next: 'a' },
          { label: 'q', next: 'c' },
        ],
      },
      c: { fix: 'f', steps: [] },
      orphan: { fix: 'o', steps: ['s'] },
      odd: {},
    },
  };
  const problems = F.validate(bad).join(' | ');
  assert.match(problems, /missing node "zzz"/);
  assert.match(problems, /loop through "a"/);
  assert.match(problems, /fix "c" has no steps/);
  assert.match(problems, /"orphan" cannot be reached/);
  assert.match(problems, /"odd" cannot be reached/);
});

test('walking a topic: answer moves forward, back undoes it, a wrong index changes nothing', () => {
  let s = F.start('no-mic');
  assert.equal(F.current(s).ask, 'What does the microphone button show?');
  assert.equal(F.isFix(s), false);
  assert.equal(F.answer(s, 9), s);
  s = F.answer(s, 0);
  assert.equal(F.isFix(s), true);
  assert.equal(F.current(s).fix, 'Unmute yourself');
  assert.equal(s.path.length, 1);
  const b = F.back(s);
  assert.equal(b.at, 'state');
  assert.equal(b.path.length, 0);
  assert.equal(F.back(b), b);
  assert.throws(() => F.start('nope'), /unknown topic/);
});

test('a longer path records each answer and reads as a note to the trainer', () => {
  let s = F.start('no-join');
  s = F.answer(s, 2);
  s = F.answer(s, 1);
  assert.equal(F.current(s).fix, 'One device at a time');
  const text = F.report(s, { name: 'Amina', cls: 'ICT class 6' });
  assert.match(text, /^Amina: I had a problem in ICT class 6: I cannot join the class\./);
  assert.match(text, /I see an error message\./);
  assert.match(text, /already in this class on another device/);
  assert.match(text, /I tried: One device at a time\.$/);
});

test('search ranks tag matches first and returns everything for an empty query', () => {
  assert.equal(F.search('').length, F.TOPICS.length);
  assert.equal(F.search('microphone')[0].id, 'no-mic');
  assert.equal(F.search('quiz timer')[0].id, 'quiz-send');
  assert.equal(F.search('zzzzqq').length, 0);
  assert.ok(F.search('camera').some(t => t.id === 'no-camera'));
  assert.ok(F.search('lag')[0].id === 'freezing');
});
