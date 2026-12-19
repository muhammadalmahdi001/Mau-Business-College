// Feedback and results for a learner: how they did in quizzes and polls of recent classes, and when results were released.
import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { fmtDateTime } from '../core/format.js';
import { pageHead, card, bubble } from '../ui/misc.js';
import { statusChip, chip } from '../ui/chip.js';
import { empty, loading, errorBox } from '../ui/empty.js';
import { progress } from '../ui/progress.js';

import { lt } from '../learn/i18n.js';
export default async function results({ root }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({
      title: lt('Feedback and results'),
      lede: lt(
        'Quiz scores and poll answers from your classes. Scores are provisional until your trainer shares them.',
      ),
    }),
    body,
  );
  try {
    const [dash, att] = await Promise.all([
      api.get('/api/v1/dashboard/student'),
      api.get('/api/v1/attendance/me'),
    ]);
    // Only classes the learner actually joined have quizzes and polls they may read.
    const joined = new Set(
      att.history.filter(x => ['present', 'late', 'left_early'].includes(x.status)).map(x => x.sessionId),
    );
    const past = (dash.past || []).filter(s => joined.has(s.id)).slice(0, 12);
    const rows = await Promise.all(
      past.map(async s => ({
        s,
        quizzes: (
          await api.get(`/api/v1/sessions/${s.id}/quizzes`).catch(() => ({ quizzes: [] }))
        ).quizzes.filter(q => q.status !== 'draft'),
        polls: (await api.get(`/api/v1/sessions/${s.id}/polls`).catch(() => ({ polls: [] }))).polls.filter(
          p => p.status !== 'draft',
        ),
        fb: await api.get(`/api/v1/sessions/${s.id}/feedback/form`).catch(() => null),
      })),
    );
    const withStuff = rows.filter(r => r.quizzes.length || r.polls.length || r.fb);
    mount(
      body,
      withStuff.length
        ? withStuff.map(({ s, quizzes, polls, fb }) =>
            card(
              s.title,
              h(
                'div',
                { class: 'stack' },
                h('p', { class: 'muted small' }, fmtDateTime(s.plannedStart)),
                quizzes.length
                  ? h(
                      'ul',
                      { class: 'rows' },
                      quizzes.map(q =>
                        h(
                          'li',
                          {},
                          bubble('quiz'),
                          h(
                            'div',
                            { class: 'grow' },
                            h('div', { class: 'title' }, q.title),
                            h('div', { class: 'sub' }, lt('{a} questions', { a: q.questions })),
                          ),
                          q.mine?.submittedAt
                            ? q.mine.score != null
                              ? chip(`${q.mine.score} / ${q.mine.max ?? '?'}`, 'covered', 'check')
                              : chip(lt('Sent. Score not shared yet'), 'info', 'info')
                            : chip(lt('Not taken'), 'neutral', 'clock'),
                        ),
                      ),
                    )
                  : null,
                polls.length
                  ? h(
                      'p',
                      { class: 'small muted' },
                      polls.length === 1
                        ? lt('1 poll in this class.')
                        : lt('{a} polls in this class.', { a: polls.length }),
                    )
                  : null,
                fb
                  ? h(
                      'div',
                      { class: 'row' },
                      fb.submitted
                        ? chip(lt('Feedback sent'), 'covered', 'check')
                        : fb.available
                          ? h(
                              'a',
                              { class: 'btn btn-secondary btn-small', href: `#/classes/${s.id}/feedback` },
                              lt('Give feedback'),
                            )
                          : null,
                    )
                  : null,
                h('a', { href: `#/classes/${s.id}/summary` }, lt('Open the class summary')),
              ),
            ),
          )
        : empty({
            icon: 'chart',
            title: lt('No results yet'),
            text: lt('After a class with a quiz, your score appears here once your trainer shares it.'),
          }),
    );
  } catch (e) {
    mount(body, errorBox(e));
  }
}
