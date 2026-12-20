import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../../frontend/js/learn/lib/backup.js';

const note = (sessionId, text, updatedAt = 100) => ({
  sessionId,
  title: 'Class ' + sessionId,
  date: 1,
  text,
  tags: ['x'],
  pinned: false,
  marks: [],
  updatedAt,
});
const make = (over = {}) =>
  B.buildBackup({
    notes: [note('s1', 'one'), note('s2', 'two')],
    goals: { studyMinutes: 300, classes: null, notes: null },
    prefs: { theme: 'dark' },
    deck: [{ id: 'a', term: 'Asset', box: 3 }],
    studyLog: [{ id: 'l1', at: 5, minutes: 25, topic: '' }],
    now: 1000,
    ...over,
  });

test('checksum is stable, sensitive to any change, and eight hex digits', () => {
  assert.equal(B.checksum('hello'), B.checksum('hello'));
  assert.notEqual(B.checksum('hello'), B.checksum('hellp'));
  assert.match(B.checksum(''), /^[0-9a-f]{8}$/);
  assert.equal(B.checksum('a'), 'e40c292c');
});

test('a backup built here validates, and the summary counts what is in it', () => {
  const v = B.validateBackup(B.toFileText(make()));
  assert.equal(v.ok, true, v.errors.join('; '));
  assert.deepEqual(v.summary, { notes: 2, cards: 1, sessions: 1, goals: 1, createdAt: 1000 });
});

test('files that are not backups, are damaged or are the wrong version are refused with a reason', () => {
  assert.match(B.validateBackup('not json').errors[0], /could not be read/);
  assert.match(B.validateBackup('{"schema":"other"}').errors[0], /not a MAU Business College learner backup/);
  assert.match(B.validateBackup('[]').errors[0], /not a MAU Business College learner backup/);
  const b = make();
  assert.match(B.validateBackup({ ...b, version: 9 }).errors.join(' '), /version 9/);
  const tampered = JSON.parse(B.toFileText(b));
  tampered.data.notes[0].text = 'changed';
  assert.match(B.validateBackup(tampered).errors.join(' '), /changed or cut short/);
  const cut = B.toFileText(b).slice(0, -40);
  assert.equal(B.validateBackup(cut).ok, false);
});

test('structural problems are named: bad notes, long notes, bad cards', () => {
  const bad = make({ notes: [{ sessionId: 5, text: 'x' }] });
  assert.match(B.validateBackup(bad).errors.join(' '), /Note 1 is damaged/);
  const long = make({ notes: [note('s1', 'x'.repeat(50001))] });
  assert.match(B.validateBackup(long).errors.join(' '), /longer than the allowed/);
  const cards = make({ deck: [{ id: 'a' }] });
  assert.match(B.validateBackup(cards).errors.join(' '), /flashcards are damaged/);
  const many = make({ notes: Array.from({ length: 501 }, (_, i) => note('s' + i, 'x')) });
  assert.match(B.validateBackup(many).errors.join(' '), /too long/);
});

test('planImport adds missing notes, replaces only with a newer copy, and skips equal or older ones', () => {
  const backup = make({
    notes: [
      note('s1', 'new text', 500),
      note('s2', 'same', 100),
      note('s3', 'older', 50),
      note('s4', 'fresh', 10),
    ],
  });
  const plan = B.planImport(backup, {
    currentNotes: [
      { sessionId: 's1', text: 'old', updatedAt: 200 },
      { sessionId: 's2', text: 'same', updatedAt: 999 },
      { sessionId: 's3', text: 'newer here', updatedAt: 300 },
      { sessionId: 's4', text: '   ', updatedAt: 1 },
    ],
  });
  assert.deepEqual(plan.notes, { add: ['s4'], replace: ['s1'], skip: ['s2', 's3'] });
});

test('planImport takes goals only where the learner has none, and counts cards and sessions', () => {
  const backup = make({
    goals: { studyMinutes: 300, classes: 4, notes: null },
    deck: [
      { id: 'a', term: 'A', box: 3 },
      { id: 'b', term: 'B', box: 1 },
      { id: 'c', term: 'C', box: 2 },
    ],
    studyLog: [
      { id: 'l1', at: 1, minutes: 5 },
      { id: 'l2', at: 2, minutes: 5 },
    ],
  });
  const plan = B.planImport(backup, {
    currentGoals: { studyMinutes: 120, classes: null },
    deck: [
      { id: 'a', box: 1 },
      { id: 'b', box: 4 },
    ],
    studyLog: [{ id: 'l1' }],
  });
  assert.deepEqual(plan.goals, { classes: 4 });
  assert.deepEqual(plan.cards, { add: 1, upgrade: 1 });
  assert.deepEqual(plan.sessions, { add: 1 });
});

test('merging decks keeps the further-along copy, and merging logs keeps one of each id in time order', () => {
  const deck = B.mergeDecks(
    [
      { id: 'a', term: 'A', box: 4 },
      { id: 'b', term: 'B', box: 1 },
    ],
    [
      { id: 'a', term: 'A', box: 2 },
      { id: 'b', term: 'B', box: 3 },
      { id: 'c', term: 'C', box: 1 },
    ],
  );
  assert.deepEqual(
    deck.map(c => [c.id, c.box]),
    [
      ['a', 4],
      ['b', 3],
      ['c', 1],
    ],
  );
  const log = B.mergeLogs(
    [{ id: 'x', at: 20, minutes: 10 }],
    [
      { id: 'x', at: 20, minutes: 99 },
      { id: 'y', at: 10, minutes: 5 },
      { id: 'z', at: 'bad', minutes: 5 },
      { id: 'w', at: 30, minutes: 0 },
    ],
  );
  assert.deepEqual(
    log.map(e => [e.id, e.minutes]),
    [
      ['y', 5],
      ['x', 10],
    ],
  );
  assert.equal(
    B.mergeLogs(
      [],
      Array.from({ length: 1200 }, (_, i) => ({ id: 'i' + i, at: i, minutes: 5 })),
    ).length,
    1000,
  );
});

test('describePlan reads as a sentence, and says so when there is nothing to do', () => {
  const plan = {
    notes: { add: ['a', 'b'], replace: ['c'], skip: [] },
    goals: { classes: 3 },
    cards: { add: 4, upgrade: 0 },
    sessions: { add: 0 },
  };
  assert.equal(
    B.describePlan(plan),
    '2 new notes, 1 note updated to the newer copy, 4 new flashcards, 1 goal',
  );
  assert.equal(
    B.describePlan({
      notes: { add: [], replace: [], skip: ['a'] },
      goals: {},
      cards: { add: 0, upgrade: 0 },
      sessions: { add: 0 },
    }),
    '1 note left as it is',
  );
  assert.equal(
    B.describePlan({
      notes: { add: [], replace: [], skip: ['a', 'b'] },
      goals: {},
      cards: { add: 0, upgrade: 0 },
      sessions: { add: 0 },
    }),
    '2 notes left as they are',
  );
  assert.match(
    B.describePlan({
      notes: { add: [], replace: [], skip: [] },
      goals: {},
      cards: { add: 0, upgrade: 0 },
      sessions: { add: 0 },
    }),
    /^Nothing new/,
  );
});
