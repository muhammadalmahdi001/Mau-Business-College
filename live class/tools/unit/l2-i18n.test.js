// Keeps the Kiswahili file honest: nothing the screens ask for is missing, nothing stale is left, placeholders survive.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sw from '../../frontend/js/locales/learn-sw.js';

const root = path.resolve(
  path.dirname(decodeURIComponent(new URL(import.meta.url).pathname)),
  '../../frontend/js',
);
const walk = (d, out = []) => {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, f.name);
    if (f.isDirectory()) walk(p, out);
    else if (p.endsWith('.js') && !p.includes('/locales/')) out.push(p);
  }
  return out;
};
const files = [
  ...walk(path.join(root, 'views/learn')),
  ...walk(path.join(root, 'learn')),
  ...[
    'room/captions.js',
    'room/caption-console.js',
    'room/class-quiz-review.js',
    'room/support-nets.js',
    'room/learner-notes.js',
    'room/mobile-dock.js',
    'layout/shell.js',
  ].map(f => path.join(root, f)),
];
// Badge titles are sent by the server (L2-008) and translated in the browser, so they live in the backend source.
const backend = ['l2/l2-008-achievements.js', 'l3/l3-004-support-net-tests.js']
  .map(f => fs.readFileSync(path.resolve(root, '../../src/services', f), 'utf8'))
  .join('\n');
// The older (L1) screens are translated too (batch L3), so their sources count as places a sentence may live.
const older = ['views', 'views/admin', 'room', 'room/board', 'layout', 'shared', 'tools'].flatMap(d =>
  fs
    .readdirSync(path.join(root, d))
    .filter(f => f.endsWith('.js'))
    .map(f => path.join(root, d, f)),
);
const source = [...files, ...older].map(f => fs.readFileSync(f, 'utf8')).join('\n') + '\n' + backend;
const called = new Set();
for (const m of source.matchAll(/\blt\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g))
  called.add((m[1] ?? m[2]).replace(/\\'/g, "'").replace(/\\"/g, '"'));
const placeholders = s => (s.match(/\{\w+\}/g) || []).sort().join(',');

test('every sentence passed to lt() has a Kiswahili translation', () => {
  const missing = [...called].filter(k => !(k in sw));
  assert.deepEqual(missing, []);
});

test('no Kiswahili entry is stale: its English sentence still appears in the code', () => {
  const stale = Object.keys(sw).filter(
    k =>
      !source.includes(k.replace(/'/g, "\\'")) &&
      !source.includes(k) &&
      !source.includes(JSON.stringify(k).slice(1, -1)),
  );
  assert.deepEqual(stale, []);
});

test('translations keep every {placeholder} and are not just the English text', () => {
  for (const [en, s] of Object.entries(sw)) {
    assert.equal(placeholders(s), placeholders(en), `placeholders differ in: ${en}`);
    assert.ok(s.trim().length > 0, `empty translation: ${en}`);
  }
  const same = Object.entries(sw).filter(([en, s]) => en === s && en.length > 12);
  assert.deepEqual(same, []);
});

test('every troubleshooting sentence has a translation, so the guided fixes read fully in Kiswahili', async () => {
  const { TOPICS } = await import('../../frontend/js/learn/lib/troubleshoot.js');
  const { STEPS } = await import('../../frontend/js/learn/lib/onboarding.js');
  const need = new Set();
  for (const t of TOPICS) {
    need.add(t.title);
    need.add(t.blurb);
    for (const n of Object.values(t.nodes)) {
      if (n.ask) {
        need.add(n.ask);
        n.answers.forEach(a => need.add(a.label));
      }
      if (n.fix) {
        need.add(n.fix);
        n.steps.forEach(x => need.add(x));
        (n.actions || []).forEach(a => need.add(a.label));
      }
    }
  }
  for (const s of STEPS) {
    need.add(s.title);
    need.add(s.why);
    need.add(s.cta);
  }
  const { checklist, PHASE_TITLE } = await import('../../frontend/js/learn/lib/class-phase.js');
  const { KIND_LABEL } = await import('../../frontend/js/learn/lib/find.js');
  Object.values(PHASE_TITLE).forEach(x => need.add(x));
  Object.values(KIND_LABEL).forEach(x => need.add(x));
  for (const phase of ['later', 'soon', 'live', 'after', 'cancelled']) {
    for (const f of [
      {
        outcomes: 1,
        materials: 1,
        glossary: 2,
        recordings: 1,
        quizzes: [{ attempted: true, status: 'closed' }],
        attendance: 'absent',
        feedbackDone: false,
      },
      {
        outcomes: 3,
        materials: 3,
        glossary: 0,
        recordings: 0,
        quizzes: [],
        hasNote: true,
        feedbackDone: true,
      },
    ]) {
      for (const i of checklist(phase, f)) {
        need.add(i.title);
        need.add(i.text);
        need.add(i.cta);
      }
    }
  }
  assert.deepEqual(
    [...need].filter(k => !(k in sw)),
    [],
  );
});

test('shortcut descriptions, key-date wording and the accessibility statement are all translated', async () => {
  const { SHORTCUTS, CONTEXT_TITLE } = await import('../../frontend/js/learn/lib/shortcuts.js');
  const { KIND_LABEL, validateDraft } = await import('../../frontend/js/learn/lib/key-dates.js');
  const need = new Set();
  SHORTCUTS.forEach(x => need.add(x.does));
  Object.values(CONTEXT_TITLE).forEach(x => need.add(x));
  Object.values(KIND_LABEL).forEach(x => need.add(x));
  for (const d of [
    { title: ' ', kind: 'x', at: NaN },
    { title: 'x'.repeat(81), kind: 'exam', at: 0 },
    { title: 'e', kind: 'exam', at: -9e12 },
    { title: 'e', kind: 'exam', at: 9e15 },
  ])
    validateDraft(d, 1e12).forEach(x => need.add(x));
  for (const k of ['Overdue', 'Today', 'This week', 'Later', 'Done']) need.add(k);
  const { countdownParts } = await import('../../frontend/js/learn/lib/key-dates.js');
  for (const days of [-5, -1, 0, 1, 8, 30, 120])
    need.add(countdownParts({ at: 1e12 + days * 86400000, done: false }, 1e12, 'Africa/Nairobi').text);
  need.add(countdownParts({ done: true }, 0, 'Africa/Nairobi').text);
  const acc = fs.readFileSync(path.join(root, 'views/learn/accessibility.js'), 'utf8');
  const block = acc.slice(acc.indexOf('const SUPPORTED'), acc.indexOf('export default'));
  for (const m of block.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)) {
    const t = (m[1] ?? m[2]).replace(/\\'/g, "'");
    if (!t.startsWith('#/')) need.add(t);
  }
  assert.deepEqual(
    [...need].filter(k => !(k in sw)),
    [],
  );
});

test('the revision planner wording, warnings and rest line are translated', async () => {
  const { buildPlan, KIND_WORD } = await import('../../frontend/js/learn/lib/revision-plan.js');
  const need = new Set(['Normal', 'Study', 'Recall', 'Review', 'Rest']);
  const topics = [
    { id: 'a', title: 'A', weight: 1 },
    { id: 'b', title: 'B', weight: 2 },
  ];
  const days = n => Array.from({ length: n }, (_, i) => 1e12 + i * 86400000);
  for (const [t, d, m] of [
    [[], days(1), 60],
    [topics, [], 60],
    [topics, days(14), 10],
    [topics, days(4), 30],
  ])
    buildPlan({ topics: t, days: d, minutesPerDay: m, zone: 'Africa/Nairobi' }).warnings.forEach(w =>
      need.add(w.text),
    );
  buildPlan({ topics, days: days(14), minutesPerDay: 60, zone: 'Africa/Nairobi' })
    .days.at(-1)
    .tasks.forEach(t => t.minutes || need.add(t.title));
  void KIND_WORD;
  assert.deepEqual(
    [...need].filter(k => !(k in sw)),
    [],
  );
});
