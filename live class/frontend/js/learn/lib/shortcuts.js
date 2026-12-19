// The keyboard shortcuts the learner screens understand, grouped by where they work. One table feeds the help
// overlay, the accessibility page and the tests, so the list cannot drift from what the screens actually do.

export const SHORTCUTS = [
  { context: 'global', keys: ['?'], does: 'Show the shortcuts for this screen' },
  { context: 'global', keys: ['Esc'], does: 'Close a dialog or the phone sheet' },
  { context: 'quiz', keys: ['←', '→'], does: 'Previous and next question' },
  { context: 'quiz', keys: ['1', '9'], does: 'Choose the option with that number' },
  { context: 'quiz', keys: ['F'], does: 'Flag the question to come back to' },
  { context: 'player', keys: ['J', 'L'], does: 'Back and forward 10 seconds' },
  { context: 'player', keys: ['K', 'Space'], does: 'Play or pause' },
  { context: 'player', keys: ['M'], does: 'Add a mark at this moment' },
  { context: 'player', keys: ['F'], does: 'Full screen' },
  { context: 'find', keys: ['↑', '↓'], does: 'Move through the results' },
  { context: 'find', keys: ['Enter'], does: 'Open the highlighted result' },
  { context: 'flashcards', keys: ['Space'], does: 'Show the meaning' },
  { context: 'flashcards', keys: ['1'], does: 'Not yet' },
  { context: 'flashcards', keys: ['2'], does: 'I knew it' },
];

// Which groups of shortcuts apply on a screen, from the part of the address after the #.
export function contextsFor(hash) {
  const path = String(hash || '')
    .replace(/^#/, '')
    .split('?')[0];
  const found = ['global'];
  if (/^\/class\/[^/]+\/quiz\/[^/]+$/.test(path)) found.push('quiz');
  else if (/^\/watch\//.test(path)) found.push('player');
  else if (path === '/find') found.push('find');
  else if (path === '/flashcards') found.push('flashcards');
  return found;
}

export const forRoute = hash => {
  const ctx = contextsFor(hash);
  return SHORTCUTS.filter(s => ctx.includes(s.context));
};

export const CONTEXT_TITLE = {
  global: 'Everywhere',
  quiz: 'In a quiz',
  player: 'Watching a replay',
  find: 'Searching',
  flashcards: 'Practising flashcards',
};

export function grouped(list) {
  const out = new Map();
  for (const s of list) {
    if (!out.has(s.context)) out.set(s.context, []);
    out.get(s.context).push(s);
  }
  return [...out.entries()].map(([context, items]) => ({ context, title: CONTEXT_TITLE[context], items }));
}

// True when a key press should open the help: the question mark, outside any place where text is typed.
export function isHelpKey(e) {
  if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return false;
  const tag = e.target?.tagName || '';
  return !/^(INPUT|TEXTAREA|SELECT)$/.test(tag) && !e.target?.isContentEditable;
}
