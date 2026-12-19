import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as S from '../../frontend/js/learn/lib/shortcuts.js';

const root = path.resolve(
  path.dirname(decodeURIComponent(new URL(import.meta.url).pathname)),
  '../../frontend/js',
);
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('contextsFor picks the screen-specific shortcuts and always includes the global ones', () => {
  assert.deepEqual(S.contextsFor('#/class/s1/quiz/q1'), ['global', 'quiz']);
  assert.deepEqual(S.contextsFor('#/watch/s1/r1'), ['global', 'player']);
  assert.deepEqual(S.contextsFor('#/find?q=ledger'), ['global', 'find']);
  assert.deepEqual(S.contextsFor('#/flashcards'), ['global', 'flashcards']);
  assert.deepEqual(S.contextsFor('#/plan'), ['global']);
  assert.deepEqual(S.contextsFor(''), ['global']);
  assert.deepEqual(S.contextsFor('#/class/s1'), ['global'], 'the live room itself has no extra shortcuts');
});

test('forRoute and grouped list only what applies, with a heading for each group', () => {
  const g = S.grouped(S.forRoute('#/watch/s1/r1'));
  assert.deepEqual(
    g.map(x => x.title),
    ['Everywhere', 'Watching a replay'],
  );
  assert.equal(g[1].items.length, 4);
  assert.deepEqual(S.grouped([]), []);
});

test('the help key is the question mark, and never while typing or with a modifier', () => {
  const ev = (key, tag = 'DIV', extra = {}) => ({ key, target: { tagName: tag }, ...extra });
  assert.equal(S.isHelpKey(ev('?')), true);
  assert.equal(S.isHelpKey(ev('?', 'INPUT')), false);
  assert.equal(S.isHelpKey(ev('?', 'TEXTAREA')), false);
  assert.equal(S.isHelpKey(ev('?', 'DIV', { ctrlKey: true })), false);
  assert.equal(S.isHelpKey(ev('?', 'DIV', { target: { tagName: 'DIV', isContentEditable: true } })), false);
  assert.equal(S.isHelpKey(ev('a')), false);
});

test('every documented shortcut is really handled in the screen that claims it', () => {
  const quiz = read('views/learn/quiz-attempt.js');
  assert.match(quiz, /ArrowRight/);
  assert.match(quiz, /ArrowLeft/);
  assert.match(quiz, /\^\[1-9\]\$/);
  assert.match(quiz, /toLowerCase\(\) === 'f'/);
  const player = read('views/learn/watch.js');
  for (const k of ["k === 'j'", "k === 'l'", "k === 'k'", "k === 'm'", "k === 'f'"])
    assert.ok(player.includes(k), k);
  const find = read('views/learn/find.js');
  assert.match(find, /ArrowDown/);
  assert.match(find, /Enter/);
  const cards = read('views/learn/flashcards.js');
  assert.match(cards, /e\.key === ' '/);
  assert.match(cards, /e\.key === '1'/);
  assert.match(cards, /e\.key === '2'/);
  assert.match(read('learn/shortcuts-runtime.js'), /isHelpKey/);
});

test('every shortcut has keys and a description, and no key list is empty', () => {
  for (const s of S.SHORTCUTS) {
    assert.ok(s.keys.length > 0 && s.does.length > 3, JSON.stringify(s));
    assert.ok(s.context in S.CONTEXT_TITLE, s.context);
  }
});
