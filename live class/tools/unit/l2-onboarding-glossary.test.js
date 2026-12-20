import test from 'node:test';
import assert from 'node:assert/strict';
import * as O from '../../frontend/js/learn/lib/onboarding.js';
import * as G from '../../frontend/js/learn/lib/glossary.js';

test('a new learner has nothing done and the first step is next', () => {
  const r = O.evaluate(O.parseState(null), {});
  assert.equal(r.doneCount, 0);
  assert.equal(r.total, 6);
  assert.equal(r.next.id, 'device');
  assert.equal(r.complete, false);
  assert.equal(r.pct, 0);
});

test('steps finish when the app can see the result, or when the learner marks them', () => {
  let s = O.parseState(null);
  let r = O.evaluate(s, {
    netTests: 2,
    notes: 1,
    prefsSaved: true,
    goals: { studyMinutes: null, classes: 3 },
  });
  assert.deepEqual(
    r.steps.filter(x => x.done).map(x => x.id),
    ['connection', 'preferences', 'note', 'goal'],
  );
  assert.equal(r.steps.find(x => x.id === 'note').byApp, true);
  assert.equal(r.next.id, 'device');
  s = O.mark(s, 'device');
  r = O.evaluate(s, { netTests: 1 });
  assert.equal(r.steps.find(x => x.id === 'device').done, true);
  assert.equal(r.steps.find(x => x.id === 'device').byApp, false);
});

test('reminders count only when switched on and allowed on the device', () => {
  const d = signals => O.evaluate(O.parseState(null), signals).steps.find(x => x.id === 'reminders').done;
  assert.equal(d({ reminders: true, notificationsGranted: true }), true);
  assert.equal(d({ reminders: true, notificationsGranted: false }), false);
  assert.equal(d({ reminders: false, notificationsGranted: true }), false);
});

test('marking an unknown step does nothing, a step can be unmarked, and finishing all completes the list', () => {
  let s = O.parseState('{"done":{"device":true}}');
  assert.equal(O.mark(s, 'nonsense'), s);
  assert.equal(O.evaluate(O.mark(s, 'device', false), {}).doneCount, 0);
  for (const step of O.STEPS) s = O.mark(s, step.id);
  const r = O.evaluate(s, {});
  assert.equal(r.complete, true);
  assert.equal(r.next, null);
  assert.equal(r.pct, 100);
});

test('the hub card hides when dismissed or complete, and comes back after restore', () => {
  const s = O.parseState(null);
  const open = O.evaluate(s, {});
  assert.equal(O.shouldShowCard(s, open), true);
  assert.equal(O.shouldShowCard(O.dismiss(s), open), false);
  assert.equal(O.shouldShowCard(O.restore(O.dismiss(s)), open), true);
  const all = O.STEPS.reduce((acc, x) => O.mark(acc, x.id), s);
  assert.equal(O.shouldShowCard(all, O.evaluate(all, {})), false);
});

test('parseState survives damaged storage, and every step links to a real screen', () => {
  assert.deepEqual(O.parseState('{{{'), { done: {}, dismissed: false });
  assert.deepEqual(O.parseState('{"done":5}'), { done: {}, dismissed: false });
  const screens = ['#/ready', '#/connection', '#/preferences', '#/plan', '#/notes', '#/week'];
  for (const s of O.STEPS) assert.ok(screens.includes(s.href), s.href);
  assert.equal(new Set(O.STEPS.map(s => s.id)).size, O.STEPS.length);
});

const E = (term, definition, sessionId, classTitle, at) => ({ term, definition, sessionId, classTitle, at });

test('glossary merge: same term from two classes becomes one entry with both sources', () => {
  const m = G.mergeTerms([
    E('Asset', 'Something owned.', 's1', 'Class 1', 1),
    E('asset', 'Something owned.', 's2', 'Class 2', 2),
    E('Equity', 'Owner claim.', 's2', 'Class 2', 2),
  ]);
  assert.equal(m.length, 2);
  assert.deepEqual(
    m.map(x => x.term),
    ['asset', 'Equity'],
    'the newest class wording of the term is shown',
  );
  const asset = m.find(x => x.term.toLowerCase() === 'asset');
  assert.equal(asset.definitions.length, 1, 'same wording is not repeated');
  assert.deepEqual(
    asset.sources.map(s => s.sessionId),
    ['s2', 's1'],
    'newest class first',
  );
  assert.equal(G.hasConflict(asset), false);
});

test('glossary merge: different wording is kept, newest first, and flagged as a difference', () => {
  const m = G.mergeTerms([
    E('Accrual', 'Old wording.', 's1', 'A', 1),
    E('Accrual', 'New wording.', 's2', 'B', 5),
  ]);
  assert.equal(m.length, 1);
  assert.deepEqual(m[0].definitions, ['New wording.', 'Old wording.']);
  assert.equal(G.hasConflict(m[0]), true);
  assert.equal(m[0].term, 'Accrual');
});

test('glossary merge: empty terms are dropped, order is alphabetical ignoring case, and the deck takes the newest wording', () => {
  const m = G.mergeTerms([
    E('  ', 'x', 's', 'A', 1),
    E('zebra', 'z', 's1', 'A', 1),
    E('Apple', 'a', 's1', 'A', 1),
    E('banana', 'b', 's2', 'B', 9),
  ]);
  assert.deepEqual(
    m.map(x => x.term),
    ['Apple', 'banana', 'zebra'],
  );
  assert.deepEqual(G.forDeck(m)[1], { term: 'banana', definition: 'b', sessionId: 's2' });
  assert.match(G.toText(m), /^Apple\n {2}a\n {2}\(A\)/);
});

test('glossary cache expires and tolerates bad data', () => {
  const entries = [E('a', 'b', 's', 'c', 1)];
  assert.deepEqual(G.readCache(G.writeCache(entries, 1000), 2000), entries);
  assert.equal(G.readCache(G.writeCache(entries, 1000), 1000 + 11 * 60000), null);
  assert.equal(G.readCache('nope'), null);
  assert.equal(G.readCache(null), null);
  assert.equal(G.readCache('{"at":1,"entries":5}', 2), null);
});
