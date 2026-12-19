// Quiz tools: after a quiz, turn the scores into grades, see where the class stands, and check that the quiz was fair.
// Pick a quiz, choose a tool, read the answer. Nothing here changes a mark.
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { pageHead, card } from '../ui/misc.js';
import { actionButton } from '../ui/button.js';
import { lt } from '../learn/i18n.js';
import { grid, facts } from '../tools/kit.js';
import { options, question, queryOf, cell } from '../tools/reports.js';

const note = t => h('p', { class: 'muted' }, t);

// Each tool: what it answers, extra questions (beyond the quiz), and the columns of the answer.
const TOOLS = [
  {
    id: 'grades',
    title: lt('Turn scores into grades'),
    why: lt(
      'Each student’s score and grade. Write your own scale as A:70,B:60,C:50 or leave it empty for the college scale.',
    ),
    path: '/api/v1/b8/assess/grade-scale',
    extra: [{ name: 'scale', label: lt('Grade scale (optional)'), kind: 'text', required: false }],
    cols: [
      ['name', lt('Student')],
      ['pct', lt('Score %')],
      ['grade', lt('Grade')],
    ],
  },
  {
    id: 'rank',
    title: lt('Where does each student stand?'),
    why: lt('Rank and percentile in the class for this quiz.'),
    path: '/api/v1/b8/assess/percentile',
    cols: [
      ['name', lt('Student')],
      ['pct', lt('Score %')],
      ['rank', lt('Rank')],
      ['percentile', lt('Percentile')],
    ],
  },
  {
    id: 'cut',
    title: lt('Is the pass mark fair?'),
    why: lt('Shows how many pass at different pass marks, so you can see how much a few points change.'),
    path: '/api/v1/b8/assess/cut-score',
    extra: [{ name: 'passPct', label: lt('Pass mark (%)'), kind: 'number', value: 50, required: false }],
    kv: true,
  },
  {
    id: 'rush',
    title: lt('Finished suspiciously fast'),
    why: lt('Attempts much shorter than the time allowed that still scored highly.'),
    path: '/api/v1/b8/assess/rush-answers',
    cols: [
      ['name', lt('Student')],
      ['seconds', lt('Seconds taken')],
      ['pct', lt('Score %')],
      ['threshold', lt('Fast limit (s)')],
    ],
  },
  {
    id: 'prox',
    title: lt('How able is each student, fairly?'),
    why: lt(
      'A score that takes into account how hard the questions were. Two students with the same marks can differ.',
    ),
    path: '/api/v1/b8/assess/prox',
    cols: [
      ['name', lt('Student')],
      ['score', lt('Items right')],
      ['ability', lt('Ability')],
    ],
  },
  {
    id: 'multi',
    title: lt('Does the way multiple answers are marked matter?'),
    why: lt(
      'Compares strict, partial and proportional marking, and shows who would pass or fail under a different rule.',
    ),
    path: '/api/v1/b8/assess/multiselect-audit',
    extra: [{ name: 'passPct', label: lt('Pass mark (%)'), kind: 'number', value: 50, required: false }],
    cols: [
      ['name', lt('Student')],
      ['strict', lt('Strict %')],
      ['partial', lt('Partial %')],
      ['proportional', lt('Proportional %')],
      ['flips', lt('Pass or fail changes')],
    ],
  },
  {
    id: 'items',
    title: lt('How each question did'),
    why: lt('Share correct, blanks and the answer most students wrongly chose.'),
    path: '/api/v1/b9/reports/quiz-items',
    cols: [
      ['n', lt('#')],
      ['text', lt('Question')],
      ['answers', lt('Answers')],
      ['correctPct', lt('Correct %')],
      ['blankPct', lt('Blank %')],
      ['topWrong', lt('Most chosen wrong answer')],
    ],
  },
  {
    id: 'blanks',
    title: lt('Questions left blank'),
    why: lt('Questions many students skipped, often because time ran out.'),
    path: '/api/v1/b9/assess/blanks',
    cols: [
      ['position', lt('#')],
      ['text', lt('Question')],
      ['blanks', lt('Blank')],
      ['blankPct', lt('Blank %')],
    ],
  },
  {
    id: 'lint',
    title: lt('Questions that need fixing'),
    why: lt('Questions with a problem: no right answer, duplicate options, or very short wording.'),
    path: '/api/v1/b9/assess/lint',
    cols: [
      ['position', lt('#')],
      ['text', lt('Question')],
      ['problem', lt('Problem')],
    ],
  },
  {
    id: 'guess',
    title: lt('Marks after removing lucky guesses'),
    why: lt(
      'Each student’s score after subtracting what guessing would give. A big drop means many answers were guessed.',
    ),
    path: '/api/v1/b9/assess/guess-corrected',
    cols: [
      ['student', lt('Student')],
      ['rawPct', lt('Raw %')],
      ['correctedPct', lt('Corrected %')],
      ['drop', lt('Drop')],
      ['wrong', lt('Wrong')],
      ['blank', lt('Blank')],
    ],
  },
  {
    id: 'time',
    title: lt('Time taken against score'),
    why: lt('Students who took much longer or much less time than the class, and what they scored.'),
    path: '/api/v1/b9/assess/time-score',
    cols: [
      ['student', lt('Student')],
      ['minutes', lt('Minutes')],
      ['z', lt('Time against class')],
      ['pct', lt('Score %')],
      ['reading', lt('Reading')],
    ],
  },
];

export default async function quizTools({ root }) {
  const quizSel = h(
    'select',
    { class: 'select', 'aria-label': lt('Quiz') },
    h('option', { value: '' }, lt('Choose a quiz')),
  );
  const empty = h(
    'p',
    { class: 'muted', hidden: true },
    lt('There are no quizzes yet. Make one from a class page, and it will appear here.'),
  );
  options('quiz').then(items => {
    items.forEach(i => quizSel.append(h('option', { value: i.value }, i.label)));
    empty.hidden = items.length > 0;
  });

  const cards = TOOLS.map(t => {
    const qs = (t.extra || []).map(f => question({ ...f, required: false }));
    const out = h('div', { class: 'stack' });
    const run = async () => {
      if (!quizSel.value) {
        out.replaceChildren(h('p', { class: 'hint', role: 'alert' }, lt('Choose a quiz first.')));
        return;
      }
      out.replaceChildren(h('p', { class: 'muted', role: 'status' }, lt('Working…')));
      try {
        const q = new URLSearchParams(queryOf(qs));
        q.set('quizId', quizSel.value);
        const r = await api.get(`${t.path}?${q}`);
        if (t.kv) {
          out.replaceChildren(facts(r.result || r));
          return;
        }
        const rows = r.rows || [];
        out.replaceChildren(
          r.summary ? h('p', {}, r.summary) : null,
          rows.length
            ? grid(
                rows.slice(0, 200),
                t.cols.map(([k, label]) => ({ label, get: x => cell(k, x[k]) })),
              )
            : h('p', { class: 'muted' }, lt('Nothing to show for this quiz.')),
        );
      } catch (e) {
        out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
      }
    };
    return h(
      'details',
      { class: 'check' },
      h('summary', {}, h('span', { class: 'check-title' }, t.title)),
      note(t.why),
      qs.length
        ? h(
            'div',
            { class: 'grid-2' },
            qs.map(q => q.el),
          )
        : null,
      h('div', { class: 'row-actions' }, actionButton(lt('Show'), run, { kind: 'primary' })),
      out,
    );
  });

  root.append(
    pageHead({
      title: lt('Quiz tools'),
      lede: lt('After a quiz: grades, standing, and whether the quiz was fair.'),
    }),
    h(
      'div',
      { class: 'stack' },
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, lt('Quiz')), quizSel),
      empty,
      card(lt('What would you like to know?'), h('div', { class: 'check-list' }, cards)),
    ),
  );
}
