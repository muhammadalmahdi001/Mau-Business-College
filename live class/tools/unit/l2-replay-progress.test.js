import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../frontend/js/learn/lib/replay-progress.js';
import { zonedTime } from '../../frontend/js/learn/lib/time.js';

const Z = 'Africa/Nairobi';
const store = init => ({ getItem: k => (k in init ? String(init[k]) : null) });

test('stateOf: new, in progress and watched (by percentage or by the last 90 seconds)', () => {
  assert.equal(R.stateOf(0, 3600), 'new');
  assert.equal(R.stateOf(5, 3600), 'new');
  assert.equal(R.stateOf(600, 3600), 'progress');
  assert.equal(R.stateOf(3400, 3600), 'watched');
  assert.equal(R.stateOf(1650, 1700), 'watched');
  assert.equal(R.stateOf(600, null), 'progress');
});

test('readResume reads whole seconds and ignores bad values', () => {
  assert.equal(R.readResume(store({ lc_resume_r1: '125' }), 'r1'), 125);
  assert.equal(R.readResume(store({ lc_resume_r1: 'x' }), 'r1'), 0);
  assert.equal(R.readResume(store({}), 'r1'), 0);
  assert.equal(R.readResume(null, 'r1'), 0);
  assert.equal(R.readResume(store({ lc_resume_r1: '-4' }), 'r1'), 0);
});

const base = [
  { sessionId: 's1', recId: 'r1', title: 'Double entry', at: 1000, durationSec: 3600 },
  { sessionId: 's2', recId: 'r2', title: 'Trial balance', at: 2000, durationSec: 3000 },
  { sessionId: 's3', recId: 'r3', title: 'Final accounts', at: 3000, durationSec: 4000 },
  { sessionId: 's4', recId: 'r4', title: 'Cash flow', at: 4000, durationSec: 2000 },
];

test('annotate adds position, state and percent from the saved positions', () => {
  const a = R.annotate(base, store({ lc_resume_r1: 1800, lc_resume_r2: 2950, lc_resume_r3: 3 }));
  assert.deepEqual(
    a.map(x => [x.state, x.pct]),
    [
      ['progress', 50],
      ['watched', 98],
      ['new', 0],
      ['new', 0],
    ],
  );
  assert.deepEqual(R.counts(a), { all: 4, new: 2, progress: 1, watched: 1 });
});

test('continue watching lists only in-progress recordings, most recently touched first, at most three', () => {
  const a = R.annotate(
    base,
    store({ lc_resume_r1: 600, lc_resume_r2: 600, lc_resume_r3: 600, lc_resume_r4: 600 }),
  );
  assert.deepEqual(
    R.continueWatching(a, { r1: 9000 }).map(x => x.recId),
    ['r1', 'r4', 'r3'],
  );
  assert.deepEqual(R.continueWatching(R.annotate(base, store({})), {}), []);
});

test('filter by state and by every word of the search, and sort both ways', () => {
  const a = R.annotate(base, store({ lc_resume_r1: 1800 }));
  assert.deepEqual(
    R.applyFilter(a, { state: 'progress' }).map(x => x.recId),
    ['r1'],
  );
  assert.deepEqual(
    R.applyFilter(a, { q: 'cash FLOW' }).map(x => x.recId),
    ['r4'],
  );
  assert.deepEqual(R.applyFilter(a, { q: 'trial entry' }), []);
  assert.equal(R.applyFilter(a, {}).length, 4);
  assert.deepEqual(
    R.sortItems(a).map(x => x.recId),
    ['r4', 'r3', 'r2', 'r1'],
  );
  assert.deepEqual(
    R.sortItems(a, 'oldest').map(x => x.recId),
    ['r1', 'r2', 'r3', 'r4'],
  );
});

test('groupByWeek names this week, last week and older weeks, newest group first', () => {
  const now = zonedTime({ y: 2026, m: 11, d: 12, hh: 12 }, Z);
  const at = (d, m = 11) => zonedTime({ y: 2026, m, d, hh: 9 }, Z);
  const items = [
    { at: at(10), title: 'a' },
    { at: at(11), title: 'b' },
    { at: at(4), title: 'c' },
    { at: at(20, 10), title: 'd' },
  ];
  const g = R.groupByWeek(items, Z, now);
  assert.deepEqual(
    g.map(x => [x.label, x.items.length]),
    [
      ['This week', 2],
      ['Last week', 1],
      ['Week of 2026-10-19', 1],
    ],
  );
});

test('time left to watch ignores watched recordings and counts the rest from where the learner stopped', () => {
  const a = R.annotate(base, store({ lc_resume_r1: 1800, lc_resume_r2: 2990 }));
  assert.equal(R.totalWatchLeftMin(a), Math.round((1800 + 4000 + 2000) / 60));
});
