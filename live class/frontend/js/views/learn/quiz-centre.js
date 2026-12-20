// Quiz centre: quizzes open now that the learner has not finished, and every quiz they have taken with the mark.
// Reviews open once the trainer closes a quiz.
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { fmtDateTime } from '../../core/format.js';
import { pageHead, card } from '../../ui/misc.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { chip } from '../../ui/chip.js';
import { lt } from '../../learn/i18n.js';
import { metric, pctText } from '../../learn/common.js';

const tone = pct => (pct === null ? 'neutral' : pct >= 70 ? 'covered' : pct >= 50 ? 'waiting' : 'problem');

function availableCard(list) {
  if (!list.length) return null;
  return card(
    lt('Open now'),
    h(
      'ul',
      { class: 'rows' },
      list.map(q =>
        h(
          'li',
          {},
          h('span', { class: 'icon-bubble amber' }, icon('quiz')),
          h(
            'div',
            { class: 'grow' },
            h('div', { class: 'title' }, q.title),
            h(
              'div',
              { class: 'sub' },
              `${q.classTitle} · ${lt('{n} questions', { n: q.questions })}${q.timeLimitSec ? ' · ' + lt('{n} min limit', { n: Math.round(q.timeLimitSec / 60) }) : ''}`,
            ),
          ),
          h(
            'a',
            { class: 'btn btn-primary btn-small', href: `#/class/${q.sessionId}/quiz/${q.quizId}` },
            q.started ? lt('Continue') : lt('Start'),
          ),
        ),
      ),
    ),
    { className: 'card-accent' },
  );
}

function historyRow(q) {
  return h(
    'tr',
    {},
    h('td', {}, h('div', { class: 'title' }, q.title), h('div', { class: 'small muted' }, q.classTitle)),
    h('td', { class: 'nowrap' }, fmtDateTime(q.submittedAt)),
    h(
      'td',
      {},
      q.max === null ? '—' : `${q.score} / ${q.max}`,
      q.auto ? h('div', { class: 'small muted' }, lt('Sent automatically at the time limit')) : null,
    ),
    h('td', {}, q.pct === null ? '—' : chip(pctText(q.pct), tone(q.pct), q.pct >= 50 ? 'check' : 'alert')),
    h(
      'td',
      {},
      q.reviewable
        ? h(
            'a',
            { class: 'btn btn-secondary btn-small', href: `#/quizzes/${q.quizId}/review` },
            lt('Review answers'),
          )
        : h('span', { class: 'small muted' }, lt('Opens when your trainer closes the quiz')),
    ),
  );
}

export default async function quizCentre({ root }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({
      title: lt('Quizzes'),
      lede: lt('Quizzes you can take now and the marks you have earned so far.'),
    }),
    body,
  );
  try {
    const r = await api.get('/api/v1/learner/quizzes');
    mount(
      body,
      availableCard(r.available),
      h(
        'div',
        { class: 'metrics' },
        metric(lt('Quizzes taken'), r.summary.taken, { iconName: 'quiz' }),
        metric(lt('Average'), pctText(r.summary.average), { iconName: 'chart' }),
        metric(lt('Best'), pctText(r.summary.best), { iconName: 'star' }),
      ),
      card(
        lt('Your results'),
        r.history.length
          ? h(
              'div',
              { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Table, scrolls sideways' },
              h(
                'table',
                { class: 'table' },
                h('caption', { class: 'sr-only' }, lt('Quizzes you have taken')),
                h(
                  'thead',
                  {},
                  h(
                    'tr',
                    {},
                    [lt('Quiz'), lt('Sent'), lt('Mark'), lt('Percent'), ''].map(x =>
                      h('th', { scope: 'col' }, x),
                    ),
                  ),
                ),
                h('tbody', {}, r.history.map(historyRow)),
              ),
            )
          : empty({
              icon: 'quiz',
              title: lt('No quizzes taken yet'),
              text: lt(
                'When a trainer opens a quiz during a live class, it appears at the top of this page.',
              ),
            }),
      ),
    );
  } catch (e) {
    mount(
      body,
      errorBox(e, () => location.reload()),
    );
  }
}
