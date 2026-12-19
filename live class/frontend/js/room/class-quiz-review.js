// Class-level quiz review for trainers (L3-003): for each quiz, how many handed in, the spread of marks, and for
// every question how many were right and which wrong answer drew the most learners, so it is clear what to teach
// again. Learners' own review is a different screen; this one is staff only.
import { h, mount } from '../core/dom.js';
import { card, stat } from '../ui/misc.js';
import { dataTable } from '../ui/table.js';
import { hbars } from '../ui/charts.js';
import { chip } from '../ui/chip.js';
import { loading, errorBox } from '../ui/empty.js';
import { button } from '../ui/button.js';
import { lt } from '../learn/i18n.js';

export default function classQuizReview(c) {
  if (!c.isStaff) return null;
  const box = h('div', { class: 'stack' }, loading());

  const quizCard = q => {
    const missing = q.notSubmitted;
    return card(
      q.title,
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'row wrap' },
          chip(q.status === 'closed' ? lt('Closed') : lt('Open'), q.status === 'closed' ? 'neutral' : 'info'),
          stat(lt('Handed in'), `${q.submitted}`, lt('of {n}', { n: q.submitted + missing.length })),
          stat(lt('Average'), q.average === null ? '–' : `${q.average}%`),
          stat(lt('Median'), q.median === null ? '–' : `${q.median}%`),
        ),
        q.submitted
          ? h(
              'div',
              {},
              h('h4', { class: 'small' }, lt('How marks are spread')),
              hbars(
                q.buckets.map(b => ({ label: `${b.from}–${b.to}%`, value: b.n })),
                { format: v => String(v) },
              ),
            )
          : h('p', { class: 'muted' }, lt('Nobody has handed this in yet.')),
        q.reteach.length
          ? h(
              'p',
              { class: 'small' },
              h('strong', {}, lt('Worth teaching again: ')),
              q.reteach
                .map(
                  (id, i) =>
                    `${i ? ', ' : ''}${lt('Question {n}', { n: q.questions.findIndex(x => x.id === id) + 1 })}`,
                )
                .join(''),
            )
          : null,
        h('h4', { class: 'small' }, lt('Questions')),
        h(
          'ol',
          { class: 'stack-sm' },
          q.questions.map(x =>
            h(
              'li',
              {},
              h('div', {}, x.text),
              h(
                'div',
                { class: 'small muted' },
                x.pctRight === null ? lt('No answers yet') : lt('{n}% right', { n: x.pctRight }),
                x.blank ? ' · ' + lt('{n} left blank', { n: x.blank }) : '',
              ),
              x.commonWrong
                ? h(
                    'div',
                    { class: 'small' },
                    lt('Most common wrong answer: {text} ({n} learners)', {
                      text: x.commonWrong.text,
                      n: x.commonWrong.chosen,
                    }),
                  )
                : null,
            ),
          ),
        ),
        h('h4', { class: 'small' }, lt('Marks by learner')),
        dataTable({
          caption: lt('Marks by learner'),
          columns: [
            { key: 'name', label: lt('Learner') },
            { key: 'pct', label: lt('Mark'), num: true, render: r => (r.pct === null ? '–' : `${r.pct}%`) },
            {
              key: 'submittedAt',
              label: lt('Handed in'),
              render: r => new Date(r.submittedAt).toLocaleString(),
              value: r => r.submittedAt,
            },
          ],
          rows: q.learners,
          initialSort: { key: 'pct', dir: 'asc' },
          emptyTitle: lt('Nothing handed in yet'),
        }).el,
        missing.length
          ? h(
              'details',
              {},
              h('summary', {}, lt('{n} have not handed in', { n: missing.length })),
              h(
                'ul',
                { class: 'rows' },
                missing.map(m => h('li', {}, m.name)),
              ),
            )
          : null,
      ),
    );
  };

  async function load() {
    try {
      const r = await c.api.get(`/api/v1/sessions/${c.sid}/l3/quiz-review`);
      mount(
        box,
        r.quizzes.length
          ? r.quizzes.map(quizCard)
          : h('p', { class: 'muted' }, lt('No quizzes have been run in this class yet.')),
        button(lt('Refresh'), { small: true, onclick: load }),
      );
    } catch (e) {
      mount(box, errorBox(e, load));
    }
  }

  return { id: 'class-quiz-review', title: lt('Quiz results'), el: box, start: load, shown: load };
}
