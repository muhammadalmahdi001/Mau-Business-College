// Review of one finished quiz: each question with the learner's choice, the correct answer and the marks.
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { pageHead, card } from '../../ui/misc.js';
import { loading, errorBox } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { segmented } from '../../ui/field.js';
import { lt } from '../../learn/i18n.js';
import { backLink, metric, ring, pctText } from '../../learn/common.js';

function optionRow(o) {
  const state = o.correct && o.chosen ? 'right' : o.correct ? 'missed' : o.chosen ? 'wrong' : 'plain';
  const words = {
    right: lt('Your answer, correct'),
    missed: lt('Correct answer'),
    wrong: lt('Your answer, incorrect'),
    plain: '',
  };
  return h(
    'li',
    { class: ['rv-opt', 'is-' + state] },
    h(
      'span',
      { class: 'rv-mark', 'aria-hidden': 'true' },
      state === 'right' || state === 'missed'
        ? icon('check', { size: 18 })
        : state === 'wrong'
          ? icon('x', { size: 18 })
          : null,
    ),
    h('span', { class: 'grow' }, o.text),
    words[state] ? h('span', { class: 'small' }, words[state]) : null,
  );
}

function questionCard(q, i) {
  return h(
    'section',
    { class: ['card', 'rv-card', q.isCorrect ? 'is-right' : q.answered ? 'is-wrong' : 'is-blank'] },
    h(
      'div',
      { class: 'qz-meta' },
      h('span', { class: 'chip chip-neutral' }, lt('Question {n}', { n: i + 1 })),
      h(
        'span',
        { class: ['chip', q.isCorrect ? 'chip-covered' : 'chip-problem'] },
        icon(q.isCorrect ? 'check' : 'x', { size: 15 }),
        `${q.earned} / ${q.points}`,
      ),
      !q.answered ? h('span', { class: 'chip chip-waiting' }, lt('Not answered')) : null,
    ),
    h('h3', {}, q.text),
    h('ul', { class: 'rv-opts' }, q.options.map(optionRow)),
  );
}

export default async function quizReview({ root, params }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(body);
  try {
    const r = await api.get(`/api/v1/learner/quizzes/${params.qid}/review`);
    let filter = 'all';
    const list = h('div', { class: 'stack' });
    const paint = () =>
      mount(
        list,
        r.questions
          .map((q, i) => ({ q, i }))
          .filter(({ q }) => filter === 'all' || (filter === 'wrong' ? !q.isCorrect : q.isCorrect))
          .map(({ q, i }) => questionCard(q, i)),
      );
    const wrong = r.questions.filter(q => !q.isCorrect).length;
    mount(
      body,
      backLink('#/quizzes', lt('Quizzes')),
      pageHead({
        title: r.quiz.title,
        lede: `${r.quiz.classTitle} · ${lt('Sent {when}', { when: fmtDateTime(r.attempt.submittedAt) })}`,
      }),
      h(
        'div',
        { class: 'metrics' },
        h(
          'div',
          { class: 'metric metric-ring' },
          ring(r.attempt.pct ?? 0, { size: 84, label: lt('Score {p} percent', { p: r.attempt.pct ?? 0 }) }),
          h(
            'div',
            {},
            h('div', { class: 'metric-value' }, pctText(r.attempt.pct)),
            h('div', { class: 'metric-label' }, `${r.attempt.score} / ${r.attempt.max}`),
          ),
        ),
        r.classStats
          ? metric(lt('Class average'), pctText(r.classStats.average), {
              hint: lt('Median {m}% from {n} learners', { m: r.classStats.median, n: r.classStats.n }),
            })
          : metric(lt('Class average'), '—', {
              hint: lt('Shown once five or more learners have sent the quiz'),
            }),
        metric(lt('To revisit'), wrong, {
          iconName: 'book',
          hint: wrong ? lt('Questions you did not get right') : lt('Nothing to revisit'),
        }),
      ),
      r.attempt.auto
        ? banner(
            'waiting',
            lt('Sent at the time limit'),
            lt('Questions you had not reached count as unanswered.'),
          )
        : null,
      h(
        'div',
        { class: 'toolbar' },
        segmented(
          [
            { value: 'all', label: lt('All questions') },
            { value: 'wrong', label: lt('Not correct') },
            { value: 'right', label: lt('Correct') },
          ],
          {
            value: 'all',
            label: lt('Show'),
            onchange: v => {
              filter = v;
              paint();
            },
          },
        ).el,
      ),
      list,
    );
    paint();
  } catch (e) {
    mount(
      body,
      backLink('#/quizzes', lt('Quizzes')),
      e.message === 'review_not_released'
        ? banner(
            'info',
            lt('Not ready yet'),
            lt('Correct answers are shown after your trainer closes the quiz.'),
          )
        : errorBox(e, () => location.reload()),
    );
  }
}
