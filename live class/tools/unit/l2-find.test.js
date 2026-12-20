import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../frontend/js/learn/lib/find.js';

const index = F.buildIndex({
  classes: [
    { id: 'c1', title: 'Double entry basics', cohortId: 'C2026-ICT', plannedStart: 5 },
    { id: 'c2', title: 'Trial balance', cohortId: 'C2026-BUS', plannedStart: 9 },
  ],
  notes: [
    {
      sessionId: 'c1',
      title: 'Double entry basics',
      snippet: 'debit equals credit; ledger accounts',
      tags: ['accounting'],
    },
  ],
  terms: [
    { term: 'Ledger', definitions: ['A book of accounts.'], sources: [{ sessionId: 'c1' }] },
    { term: 'Depreciation', definitions: ['Spreading an asset cost.'], sources: [{ sessionId: 'c2' }] },
  ],
  quizzes: [{ quizId: 'q1', title: 'Accounts check', classTitle: 'Double entry basics' }],
});

test('every kind of source becomes an entry with a link to the right screen', () => {
  const kinds = new Set(index.map(i => i.kind));
  assert.deepEqual([...kinds].sort(), ['class', 'note', 'page', 'quiz', 'term']);
  assert.equal(index.find(i => i.kind === 'class' && i.title === 'Trial balance').href, '#/classes/c2');
  assert.equal(index.find(i => i.kind === 'term' && i.title === 'Depreciation').href, '#/study/c2');
  assert.equal(index.find(i => i.kind === 'quiz').href, '#/quizzes/q1/review');
  assert.equal(index.find(i => i.kind === 'note').href, '#/notes/c1');
});

test('an empty query finds nothing, and results are grouped in a fixed order with labels', () => {
  assert.deepEqual(F.search(index, '   '), []);
  const groups = F.search(index, 'double entry');
  assert.deepEqual(
    groups.map(g => g.kind),
    ['class', 'note', 'quiz'],
  );
  assert.equal(groups[0].label, 'Classes');
  assert.equal(groups[0].items[0].title, 'Double entry basics');
});

test('searching finds terms by their meaning, notes by their tags, and pages by what a learner would call them', () => {
  assert.equal(F.search(index, 'book of accounts')[0].items[0].title, 'Ledger');
  assert.ok(F.search(index, 'accounting').some(g => g.kind === 'note'));
  const pages = F.search(index, 'kiswahili');
  assert.equal(pages[0].kind, 'page');
  assert.equal(pages[0].items[0].title, 'Preferences');
  assert.equal(F.search(index, 'microphone')[0].items[0].title, 'Fix a problem');
  assert.equal(F.search(index, 'backup')[0].items[0].title, 'My data');
});

test('perKind limits each group and every word must match', () => {
  const many = F.buildIndex({
    classes: Array.from({ length: 9 }, (_, i) => ({ id: 'c' + i, title: 'Class ' + i, cohortId: 'X' })),
  });
  assert.equal(F.search(many, 'class')[0].items.length, 5);
  assert.equal(F.search(many, 'class', { perKind: 2 })[0].items.length, 2);
  assert.deepEqual(F.search(index, 'ledger kiswahili'), []);
});

test('arrow-key movement wraps both ways and handles an empty list', () => {
  assert.equal(F.move(-1, 1, 4), 0);
  assert.equal(F.move(-1, -1, 4), 3);
  assert.equal(F.move(3, 1, 4), 0);
  assert.equal(F.move(0, -1, 4), 3);
  assert.equal(F.move(1, 1, 4), 2);
  assert.equal(F.move(0, 1, 0), -1);
});

test('an exact title match is found for the Enter key, ignoring case', () => {
  const groups = F.search(index, 'LEDGER');
  assert.equal(F.exactMatch(groups, 'ledger').href, '#/study/c1');
  assert.equal(F.exactMatch(groups, 'led'), null);
  assert.equal(F.flatten(groups).length > 0, true);
});

test('every page entry points to a screen the app has', () => {
  const routes = [
    '#/plan',
    '#/notes',
    '#/quizzes',
    '#/flashcards',
    '#/glossary',
    '#/progress',
    '#/week',
    '#/dates',
    '#/study-timer',
    '#/achievements',
    '#/replays',
    '#/preferences',
    '#/fix',
    '#/connection',
    '#/offline',
    '#/my-data',
    '#/accessibility',
    '#/start',
  ];
  for (const p of F.PAGES) assert.ok(routes.includes(p.href), p.href);
  assert.equal(new Set(F.PAGES.map(p => p.href)).size, F.PAGES.length);
});
