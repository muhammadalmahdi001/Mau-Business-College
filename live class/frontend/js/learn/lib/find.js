// One search over everything a learner has: classes, notes, key terms, quizzes and the app's own pages.
// Each source is turned into the same small shape, ranked together, and grouped by kind. No DOM, no network.
import { rank } from './search.js';

export const PAGES = [
  { title: 'Planner', href: '#/plan', keywords: 'calendar week month schedule reminders ics' },
  { title: 'My notes', href: '#/notes', keywords: 'write notes tags search export' },
  { title: 'Quizzes', href: '#/quizzes', keywords: 'quiz test marks review results' },
  { title: 'Flashcards', href: '#/flashcards', keywords: 'cards practise terms revise' },
  { title: 'Glossary', href: '#/glossary', keywords: 'terms definitions words meanings dictionary' },
  {
    title: 'My progress',
    href: '#/progress',
    keywords: 'attendance percentage eligible calendar certificate',
  },
  { title: 'My week', href: '#/week', keywords: 'weekly review goals summary' },
  { title: 'Key dates', href: '#/dates', keywords: 'exam cat assignment deadline countdown due date' },
  { title: 'Study timer', href: '#/study-timer', keywords: 'focus pomodoro study log timer' },
  { title: 'Achievements', href: '#/achievements', keywords: 'badges streak leaderboard points' },
  { title: 'Replays', href: '#/replays', keywords: 'recording watch again video' },
  {
    title: 'Preferences',
    href: '#/preferences',
    keywords: 'language kiswahili captions theme contrast text size data saver notifications quiet hours',
  },
  {
    title: 'Fix a problem',
    href: '#/fix',
    keywords: 'help trouble sound camera microphone lag join quiz not working',
  },
  { title: 'Connection test', href: '#/connection', keywords: 'internet speed network data wifi slow' },
  { title: 'Offline centre', href: '#/offline', keywords: 'offline waiting storage cache queue' },
  { title: 'My data', href: '#/my-data', keywords: 'backup export restore delete privacy download' },
  {
    title: 'Accessibility',
    href: '#/accessibility',
    keywords: 'keyboard shortcuts screen reader contrast large text captions help',
  },
  { title: 'Getting started', href: '#/start', keywords: 'setup checklist first time begin' },
];

export const KIND_ORDER = ['page', 'class', 'note', 'term', 'quiz'];
export const KIND_LABEL = {
  page: 'Pages',
  class: 'Classes',
  note: 'Notes',
  term: 'Key terms',
  quiz: 'Quizzes',
};

// sources: { classes: [{id,title,cohortId,plannedStart}], notes: [{sessionId,title,snippet,tags}], terms: [{term,definitions,sources}], quizzes: [{quizId,title,classTitle}] }
export function buildIndex({ classes = [], notes = [], terms = [], quizzes = [] } = {}) {
  return [
    ...PAGES.map(p => ({ kind: 'page', title: p.title, text: p.keywords, href: p.href })),
    ...classes.map(c => ({
      kind: 'class',
      title: c.title,
      text: c.cohortId || '',
      href: `#/classes/${c.id}`,
      at: c.plannedStart,
    })),
    ...notes.map(n => ({
      kind: 'note',
      title: n.title,
      text: `${n.snippet || ''} ${(n.tags || []).join(' ')}`,
      href: `#/notes/${n.sessionId}`,
    })),
    ...terms.map(t => ({
      kind: 'term',
      title: t.term,
      text: t.definitions.join(' '),
      href: `#/study/${t.sources[0].sessionId}`,
    })),
    ...quizzes.map(q => ({
      kind: 'quiz',
      title: q.title,
      text: q.classTitle || '',
      href: `#/quizzes/${q.quizId}/review`,
    })),
  ];
}

export function search(index, query, { perKind = 5 } = {}) {
  if (!String(query).trim()) return [];
  const ranked = rank(index, query, ['title', 'text']);
  const groups = new Map();
  for (const { item, score } of ranked) {
    if (!groups.has(item.kind)) groups.set(item.kind, []);
    const list = groups.get(item.kind);
    if (list.length < perKind) list.push({ ...item, score });
  }
  return KIND_ORDER.filter(k => groups.has(k)).map(k => ({
    kind: k,
    label: KIND_LABEL[k],
    items: groups.get(k),
  }));
}

// Flat list in display order, for arrow-key movement.
export const flatten = groups => groups.flatMap(g => g.items);

export function move(index, delta, length) {
  if (!length) return -1;
  if (index < 0) return delta > 0 ? 0 : length - 1;
  return (index + delta + length) % length;
}

// The best single match when the query is an exact (case-insensitive) title, so Enter can go straight to it.
export function exactMatch(groups, query) {
  const q = String(query).trim().toLowerCase();
  return flatten(groups).find(i => i.title.toLowerCase() === q) || null;
}
