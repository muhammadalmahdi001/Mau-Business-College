import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../../frontend/js/learn/lib/study-log.js';
import * as W from '../../frontend/js/learn/lib/week-review.js';
import { zonedTime, MIN } from '../../frontend/js/learn/lib/time.js';

const Z = 'Africa/Nairobi';
const at = (y, m, d, hh = 10, mm = 0) => zonedTime({ y, m, d, hh, mm }, Z);

test('cleanPlan keeps lengths in a sensible range and falls back to defaults', () => {
  assert.deepEqual(L.cleanPlan({}), { workMin: 25, shortMin: 5, longMin: 15, rounds: 4 });
  assert.deepEqual(L.cleanPlan({ workMin: 500, shortMin: 0, longMin: 'x', rounds: 20 }), {
    workMin: 120,
    shortMin: 1,
    longMin: 15,
    rounds: 8,
  });
});

test('timer: a work phase ends after its length and moves to a short break', () => {
  const t = L.createTimer({ workMin: 10, shortMin: 2, longMin: 5, rounds: 2 });
  assert.equal(t.tick(0), null, 'not running yet');
  t.start(0);
  assert.equal(t.tick(9 * MIN), null);
  assert.equal(t.remainingMs(9 * MIN), MIN);
  const done = t.tick(10 * MIN);
  assert.deepEqual(done, { finished: 'work', next: 'short', workMinutes: 10 });
  assert.deepEqual(t.state(), { phase: 'short', round: 1, running: true, rounds: 2 });
});

test('timer: breaks lead back to work, and the last round ends in a long break then restarts', () => {
  const t = L.createTimer({ workMin: 10, shortMin: 2, longMin: 5, rounds: 2 });
  t.start(0);
  let now = 10 * MIN;
  assert.equal(t.tick(now).next, 'short');
  now += 2 * MIN;
  assert.deepEqual(t.tick(now), { finished: 'short', next: 'work', workMinutes: 0 });
  assert.equal(t.state().round, 2);
  now += 10 * MIN;
  assert.equal(t.tick(now).next, 'long');
  now += 5 * MIN;
  assert.deepEqual(t.tick(now), { finished: 'long', next: 'work', workMinutes: 0 });
  assert.deepEqual(t.state(), { phase: 'work', round: 1, running: true, rounds: 2 });
});

test('timer: pausing keeps the time used, and paused time does not count', () => {
  const t = L.createTimer({ workMin: 10 });
  t.start(0);
  t.pause(4 * MIN);
  assert.equal(t.tick(60 * MIN), null, 'a paused timer never finishes');
  assert.equal(t.remainingMs(60 * MIN), 6 * MIN);
  assert.equal(t.pendingWorkMin(60 * MIN), 4);
  t.start(60 * MIN);
  assert.equal(t.tick(65 * MIN), null);
  assert.deepEqual(t.tick(66 * MIN), { finished: 'work', next: 'short', workMinutes: 10 });
});

test('timer: pending minutes can be taken once, and reset clears everything', () => {
  const t = L.createTimer({ workMin: 25 });
  t.start(0);
  assert.equal(t.takePendingWorkMin(7 * MIN), 7);
  assert.equal(t.takePendingWorkMin(7 * MIN), 0);
  assert.equal(t.takePendingWorkMin(10 * MIN), 3);
  t.reset();
  assert.deepEqual(t.state(), { phase: 'work', round: 1, running: false, rounds: 4 });
  assert.equal(t.remainingMs(0), 25 * MIN);
  assert.equal(t.progress(0), 0);
});

test('timer: skip ends the phase now and counts the minutes already focused', () => {
  const t = L.createTimer({ workMin: 25 });
  t.start(0);
  const r = t.skip(8 * MIN);
  assert.equal(r.finished, 'work');
  assert.equal(r.next, 'short');
  assert.equal(r.workMinutes, 8);
});

test('log: add, ignore empty sessions, remove, and cap the size', () => {
  let log = [];
  log = L.addEntry(log, { at: 1, minutes: 25, topic: 'Accounts' });
  log = L.addEntry(log, { at: 2, minutes: 0 });
  log = L.addEntry(log, { at: 3, minutes: 12.4, topic: 'x'.repeat(200) });
  assert.equal(log.length, 2);
  assert.equal(log[1].minutes, 12);
  assert.equal(log[1].topic.length, 80);
  assert.equal(L.removeEntry(log, log[0].id).length, 1);
  let big = [];
  for (let i = 0; i < 1100; i++) big = L.addEntry(big, { at: i, minutes: 5 });
  assert.equal(big.length, 1000);
  assert.equal(big[0].at, 100);
});

test('parseLog survives bad storage', () => {
  assert.deepEqual(L.parseLog('not json'), []);
  assert.deepEqual(L.parseLog('{"a":1}'), []);
  assert.deepEqual(L.parseLog(null), []);
  assert.equal(
    L.parseLog(
      JSON.stringify([
        { at: 1, minutes: 5 },
        { at: 'x', minutes: 5 },
        { at: 2, minutes: -3 },
      ]),
    ).length,
    1,
  );
});

test('weekly totals and daily bars follow the college week, Monday first', () => {
  const log = [
    { id: 'a', at: at(2026, 11, 9, 8), minutes: 30, topic: 'Accounts' },
    { id: 'b', at: at(2026, 11, 9, 20), minutes: 20, topic: 'Accounts' },
    { id: 'c', at: at(2026, 11, 11, 9), minutes: 45, topic: 'Law' },
    { id: 'd', at: at(2026, 11, 8, 23), minutes: 60, topic: 'Law' },
    { id: 'e', at: at(2026, 11, 16, 0, 5), minutes: 15, topic: 'Law' },
  ];
  const anchor = at(2026, 11, 12);
  const week = L.weekEntries(log, anchor, Z);
  assert.deepEqual(
    week.map(e => e.id),
    ['a', 'b', 'c'],
  );
  assert.equal(L.totalMinutes(week), 95);
  const days = L.dailyMinutes(log, anchor, Z);
  assert.deepEqual(
    days.map(d => d.minutes),
    [50, 0, 45, 0, 0, 0, 0],
  );
  assert.equal(days[0].wd, 1);
  assert.deepEqual(L.byTopic(week), [
    { topic: 'Accounts', minutes: 50 },
    { topic: 'Law', minutes: 45 },
  ]);
  assert.deepEqual(L.byTopic([{ topic: '', minutes: 5 }]), [{ topic: 'General', minutes: 5 }]);
});

test('study streak counts days with enough study, today optional', () => {
  const now = at(2026, 11, 12, 15);
  const day = (d, minutes) => ({ id: String(d), at: at(2026, 11, d, 9), minutes });
  assert.equal(
    L.studyStreak([day(11, 20), day(10, 30), day(9, 15), day(7, 40)], now, Z),
    3,
    'today is empty so far; yesterday counts',
  );
  assert.equal(L.studyStreak([day(12, 12), day(11, 20), day(10, 30)], now, Z), 3);
  assert.equal(
    L.studyStreak([day(12, 5), day(11, 20)], now, Z),
    1,
    'five minutes today is under the minimum',
  );
  assert.equal(L.studyStreak([], now, Z), 0);
  assert.equal(L.studyStreak([day(9, 60)], now, Z), 0, 'a gap breaks the streak');
});

test('goalProgress and fmtMinutes', () => {
  assert.deepEqual(L.goalProgress(90, 300), { pct: 30, left: 210, met: false });
  assert.deepEqual(L.goalProgress(400, 300), { pct: 100, left: 0, met: true });
  assert.deepEqual(L.goalProgress(10, null), { pct: null, left: null, met: false });
  assert.equal(L.fmtMinutes(45), '45 min');
  assert.equal(L.fmtMinutes(120), '2 h');
  assert.equal(L.fmtMinutes(135), '2 h 15 min');
});

const base = {
  classes: { scheduled: 3, attended: 3 },
  quizzes: { taken: 2, average: 82.5 },
  notes: { edited: 2, words: 140 },
  goals: {},
  studyMin: 0,
  streak: 0,
  daysLeft: 0,
};

test('week review: praises what is true, and says nothing about goals that were not set', () => {
  const r = W.reviewLines(base);
  assert.deepEqual(r.good, [
    'You attended all 3 classes this week.',
    'You averaged 82.5% on 2 quizzes.',
    'You wrote or updated 2 notes (140 words).',
  ]);
  assert.deepEqual(r.next, []);
});

test('week review: missed classes are only raised once the week is over', () => {
  const missed = { ...base, classes: { scheduled: 3, attended: 1 }, daysLeft: 0 };
  assert.match(W.reviewLines(missed).next[0], /attended 1 of 3 classes/);
  assert.deepEqual(W.reviewLines({ ...missed, daysLeft: 3 }).next, []);
  assert.match(
    W.reviewLines({ ...base, classes: { scheduled: 2, attended: 0 } }).next[0],
    /did not attend any of the 2 classes/,
  );
});

test('week review: low quiz average and missing notes get a specific suggestion', () => {
  const r = W.reviewLines({ ...base, quizzes: { taken: 1, average: 40 }, notes: { edited: 0, words: 0 } });
  assert.match(r.next[0], /quiz average was 40%/);
  assert.match(r.next[1], /wrote no notes/);
  assert.equal(r.good.length, 1);
});

test('week review: study goal wording depends on days left, and streaks are mentioned from three days', () => {
  const g = { ...base, goals: { studyMinutes: 300 }, studyMin: 120, daysLeft: 3, streak: 4 };
  const r = W.reviewLines(g);
  assert.match(r.next[0], /3 h to go for your study goal, over 3 days: about 1 h a day/);
  assert.ok(r.good.some(x => x.includes('4 days in a row')));
  assert.match(W.reviewLines({ ...g, daysLeft: 0 }).next[0], /studied 2 h of your 5 h goal/);
  assert.ok(W.reviewLines({ ...g, studyMin: 300 }).good.some(x => x.includes('reached your study goal')));
  assert.ok(
    W.reviewLines({ ...base, goals: { classes: 3, notes: 2 } }).good.some(x =>
      x.includes('goal of 3 classes'),
    ),
  );
});

test('nextMilestone picks the goal that is closest to done', () => {
  const m = W.nextMilestone({
    classes: { attended: 2 },
    notes: { edited: 1 },
    goals: { studyMinutes: 300, classes: 3, notes: 5 },
    studyMin: 60,
  });
  assert.equal(m.kind, 'classes');
  assert.equal(m.text, '1 more class to your goal');
  assert.equal(
    W.nextMilestone({
      classes: { attended: 3 },
      notes: { edited: 5 },
      goals: { classes: 3, notes: 5 },
      studyMin: 0,
    }),
    null,
  );
});
