// Taking a quiz. One question at a time with a numbered navigator, flags, a clock measured against the server,
// answers saved as you go (and kept on the device if the connection drops), a review page before sending,
// and automatic sending when time runs out. Keys: arrows move, 1-9 pick an option, F flags.
import { h, mount, debounce, announce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { banner } from '../../ui/banner.js';
import { button, actionButton } from '../../ui/button.js';
import { loading, errorBox } from '../../ui/empty.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { backLink, outbox } from '../../learn/common.js';
import {
  createQuizState,
  timeLeftMs,
  urgency,
  fmtTimeLeft,
  spokenTimeLeft,
} from '../../learn/lib/quiz-state.js';

const CODE_WORD = {
  quiz_not_open: 'This quiz is not open any more.',
  no_active_attempt: 'This attempt is already finished.',
  deadline_passed: 'The time limit has passed.',
};

export default async function quizAttempt({ root, params, scope }) {
  const { sid, qid } = params;
  const base = `/api/v1/sessions/${sid}/quizzes/${qid}`;
  const page = h('div', { class: 'quiz-shell' }, loading());
  root.append(page);

  let attempt;
  try {
    attempt = await api.post(`${base}/begin`, {});
  } catch (e) {
    return mount(
      page,
      backLink('#/quizzes', lt('Quizzes')),
      errorBox({ plain: lt(CODE_WORD[e.message] || e.plain || 'We could not open this quiz.') }, () =>
        location.reload(),
      ),
    );
  }
  const loadedAt = Date.now();
  if (attempt.submitted)
    return mount(
      page,
      backLink('#/quizzes', lt('Quizzes')),
      banner(
        'covered',
        lt('You already sent this quiz'),
        lt('Your answers are in. Marks and review appear in the quiz centre.'),
      ),
    );

  const state = createQuizState(attempt.questions, attempt.answers || {});
  const saveKey = `quiz:${sid}:${qid}`;
  const totalMs = attempt.deadline ? attempt.deadline - attempt.serverNow : null;
  let phase = 'questions';
  let finished = false;

  const timer = h('div', { class: 'qz-timer', role: 'timer', 'aria-live': 'off' });
  const saveState = h('span', { class: 'save-state', role: 'status', 'aria-live': 'polite' });
  const stage = h('div', { class: 'qz-stage' });
  const nav = h('nav', { class: 'qz-nav', 'aria-label': lt('Questions') });
  const progressLine = h('div', { class: 'small muted' });

  const answersNow = () => state.serialize();

  async function persist() {
    if (finished || !state.isDirty()) return;
    saveState.textContent = lt('Saving…');
    try {
      await api.put(`${base}/progress`, { answers: answersNow() });
      state.markSaved();
      outbox.discard(saveKey);
      saveState.textContent = lt('Saved');
    } catch (e) {
      if (!e.status) {
        outbox.enqueue({
          key: saveKey,
          method: 'PUT',
          path: `${base}/progress`,
          body: { answers: answersNow() },
          label: lt('Quiz answers'),
        });
        saveState.textContent = lt('Saved on this device. We will send it when you are back online.');
      } else saveState.textContent = e.plain || lt('Could not save');
    }
  }
  const later = debounce(persist, 1200);

  async function submit(auto = false) {
    if (finished) return;
    finished = true;
    later.cancel();
    mount(
      stage,
      h(
        'div',
        { class: 'stack' },
        loading(auto ? lt('Time is up. Sending your answers.') : lt('Sending your answers')),
      ),
    );
    for (let tries = 0; tries < 4; tries++) {
      try {
        const r = await api.post(`${base}/submit`, { answers: answersNow() });
        outbox.discard(saveKey);
        return done(r, auto);
      } catch (e) {
        if (e.status) {
          finished = false;
          toast(lt(CODE_WORD[e.message] || e.plain || 'Could not send your answers.'), { tone: 'error' });
          return paint();
        }
        await new Promise(res => setTimeout(res, 1500 * (tries + 1)));
      }
    }
    outbox.enqueue({
      key: saveKey + ':submit',
      method: 'POST',
      path: `${base}/submit`,
      body: { answers: answersNow() },
      label: lt('Quiz submission'),
    });
    mount(
      stage,
      banner(
        'waiting',
        lt('You are offline'),
        lt(
          'Your answers are kept on this device and will be sent as soon as you are back online. Keep this tab or the app open.',
        ),
      ),
    );
  }

  function done(r, auto) {
    phase = 'done';
    timer.hidden = true;
    nav.hidden = true;
    mount(
      stage,
      h(
        'div',
        { class: 'stack qz-done' },
        h('span', { class: 'icon-bubble big covered' }, icon('check-circle', { size: 32 })),
        h('h1', {}, lt('Your answers are in')),
        auto || r.late
          ? banner(
              'waiting',
              lt('Sent at the time limit'),
              lt('Whatever you had answered when time ran out was sent.'),
            )
          : null,
        h('p', {}, lt('Receipt: {code}', { code: r.receipt || '—' })),
        r.score !== undefined
          ? h(
              'p',
              { class: 'qz-score' },
              lt('You scored {s} of {m}.', { s: r.score, m: state.totalPoints() }),
            )
          : h(
              'p',
              { class: 'muted' },
              lt(
                'Your mark appears in the quiz centre. Correct answers are shown after your trainer closes the quiz.',
              ),
            ),
        h(
          'div',
          { class: 'row wrap' },
          h('a', { class: 'btn btn-primary', href: `#/class/${sid}` }, lt('Back to the class')),
          h('a', { class: 'btn btn-secondary', href: '#/quizzes' }, lt('Quiz centre')),
        ),
      ),
    );
  }

  function question() {
    const q = state.current;
    const multiple = q.type === 'multiple';
    const name = 'opt-' + q.id;
    const opts = q.options.map((o, i) => {
      const chosen = state.isChosen(q.id, o.id);
      const input = h('input', {
        type: multiple ? 'checkbox' : 'radio',
        name,
        value: o.id,
        checked: chosen,
        onchange: () => {
          state.choose(q.id, o.id);
          paintNav();
          later();
          paintProgress();
          label.forEach(l => l.classList.toggle('is-chosen', state.isChosen(q.id, l.dataset.id)));
        },
      });
      const l = h(
        'label',
        { class: ['qz-option', chosen && 'is-chosen'], dataset: { id: o.id } },
        input,
        h('span', { class: 'qz-key', 'aria-hidden': 'true' }, String(i + 1)),
        h('span', { class: 'qz-text' }, o.text),
      );
      return l;
    });
    const label = opts;
    return h(
      'section',
      { class: 'card qz-card', 'aria-labelledby': 'qz-q' },
      h(
        'div',
        { class: 'qz-meta' },
        h(
          'span',
          { class: 'chip chip-neutral' },
          lt('Question {n} of {t}', { n: state.index + 1, t: state.questions.length }),
        ),
        h('span', { class: 'chip chip-info' }, lt('{p} marks', { p: q.points })),
        multiple ? h('span', { class: 'chip chip-waiting' }, lt('Choose all that apply')) : null,
      ),
      h('h2', { id: 'qz-q', class: 'qz-question' }, q.text),
      h('fieldset', { class: 'qz-options' }, h('legend', { class: 'sr-only' }, q.text), opts),
      h(
        'div',
        { class: 'row wrap between' },
        h(
          'div',
          { class: 'row' },
          button(state.isFlagged(q.id) ? lt('Remove flag') : lt('Flag for later'), {
            small: true,
            icon: 'flag',
            pressed: state.isFlagged(q.id),
            onclick: () => {
              state.toggleFlag(q.id);
              paint();
            },
          }),
          state.isAnswered(q.id)
            ? button(lt('Clear answer'), {
                small: true,
                kind: 'tertiary',
                onclick: () => {
                  state.clear(q.id);
                  later();
                  paint();
                },
              })
            : null,
        ),
        h(
          'div',
          { class: 'row' },
          button(lt('Previous'), {
            icon: 'arrow-left',
            disabled: state.index === 0,
            onclick: () => {
              state.prev();
              paint();
            },
          }),
          state.index < state.questions.length - 1
            ? button(lt('Next'), {
                kind: 'primary',
                icon: 'arrow-right',
                onclick: () => {
                  state.next();
                  paint();
                },
              })
            : button(lt('Review answers'), {
                kind: 'primary',
                icon: 'check',
                onclick: () => {
                  phase = 'review';
                  paint();
                },
              }),
        ),
      ),
    );
  }

  function review() {
    const s = state.summary();
    return h(
      'section',
      { class: 'card qz-card' },
      h('h2', {}, lt('Check before you send')),
      s.unanswered
        ? banner(
            'waiting',
            lt('{n} unanswered', { n: s.unanswered }),
            lt('You can still go back. Unanswered questions score zero.'),
          )
        : banner(
            'covered',
            lt('Every question has an answer'),
            lt('Look over anything you flagged, then send.'),
          ),
      h(
        'ol',
        { class: 'qz-review' },
        state.questions.map((q, i) =>
          h(
            'li',
            {},
            h(
              'button',
              {
                type: 'button',
                class: ['qz-review-row', 'is-' + state.statusOf(q.id)],
                onclick: () => {
                  state.goto(i);
                  phase = 'questions';
                  paint();
                },
              },
              h('span', { class: 'qz-num' }, i + 1),
              h('span', { class: 'grow' }, q.text),
              h(
                'span',
                {
                  class:
                    'chip chip-' +
                    (state.statusOf(q.id) === 'answered'
                      ? 'covered'
                      : state.statusOf(q.id) === 'flagged'
                        ? 'waiting'
                        : 'problem'),
                },
                state.statusOf(q.id) === 'answered'
                  ? lt('Answered')
                  : state.statusOf(q.id) === 'flagged'
                    ? lt('Flagged')
                    : lt('Unanswered'),
              ),
            ),
          ),
        ),
      ),
      h(
        'div',
        { class: 'row wrap between' },
        button(lt('Back to questions'), {
          icon: 'arrow-left',
          onclick: () => {
            phase = 'questions';
            paint();
          },
        }),
        actionButton(
          lt('Send my answers'),
          async () => {
            if (
              s.unanswered &&
              !(await confirmDialog({
                title: lt('Send with {n} unanswered?', { n: s.unanswered }),
                text: lt('You cannot change your answers after sending.'),
                confirmLabel: lt('Send anyway'),
                cancelLabel: lt('Keep working'),
              }))
            )
              return;
            await submit(false);
          },
          { kind: 'primary', icon: 'send' },
        ),
      ),
    );
  }

  function paintNav() {
    mount(
      nav,
      h(
        'div',
        { class: 'qz-nav-grid' },
        state.questions.map((q, i) =>
          h(
            'button',
            {
              type: 'button',
              class: [
                'qz-nav-btn',
                'is-' + state.statusOf(q.id),
                i === state.index && phase === 'questions' && 'is-current',
              ],
              'aria-label': lt('Question {n}, {s}', {
                n: i + 1,
                s:
                  state.statusOf(q.id) === 'answered'
                    ? lt('answered')
                    : state.statusOf(q.id) === 'flagged'
                      ? lt('flagged')
                      : lt('not answered'),
              }),
              'aria-current': i === state.index && phase === 'questions' ? 'step' : undefined,
              onclick: () => {
                state.goto(i);
                phase = 'questions';
                paint();
              },
            },
            i + 1,
          ),
        ),
      ),
      h(
        'div',
        { class: 'qz-legend small muted' },
        h('span', {}, h('i', { class: 'qz-dot is-answered' }), lt('Answered')),
        h('span', {}, h('i', { class: 'qz-dot is-flagged' }), lt('Flagged')),
        h('span', {}, h('i', { class: 'qz-dot is-unanswered' }), lt('Not yet')),
      ),
      button(lt('Review and send'), {
        block: true,
        small: true,
        onclick: () => {
          phase = 'review';
          paint();
        },
      }),
    );
  }
  function paintProgress() {
    const s = state.summary();
    progressLine.textContent = lt('{a} of {t} answered', { a: s.answered, t: s.total });
  }
  function paint() {
    paintNav();
    paintProgress();
    mount(stage, phase === 'review' ? review() : question());
    stage.querySelector('h2')?.focus?.();
  }

  const tick = () => {
    const ms = timeLeftMs({ deadline: attempt.deadline, serverNow: attempt.serverNow, loadedAt });
    if (ms === null || finished) return;
    timer.textContent = fmtTimeLeft(ms);
    timer.className = 'qz-timer is-' + urgency(ms, totalMs);
    const say = spokenTimeLeft(ms);
    if (say) announce(say, ms <= 60000 ? 'assertive' : 'polite');
    if (ms <= 0) submit(true);
  };
  const onKey = e => {
    if (
      phase !== 'questions' ||
      finished ||
      (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.key.length === 1)
    )
      return;
    if (e.key === 'ArrowRight') {
      state.next();
      paint();
    } else if (e.key === 'ArrowLeft') {
      state.prev();
      paint();
    } else if (e.key.toLowerCase() === 'f') {
      state.toggleFlag(state.current.id);
      paint();
    } else if (/^[1-9]$/.test(e.key)) {
      const o = state.current.options[+e.key - 1];
      if (o) {
        state.choose(state.current.id, o.id);
        later();
        paint();
      }
    }
  };
  document.addEventListener('keydown', onKey);
  scope.add(() => document.removeEventListener('keydown', onKey));
  scope.interval(tick, 1000);
  scope.add(() => {
    later.cancel();
    if (!finished && state.isDirty())
      outbox.enqueue({
        key: saveKey,
        method: 'PUT',
        path: `${base}/progress`,
        body: { answers: answersNow() },
        label: lt('Quiz answers'),
      });
  });
  const online = () => outbox.size() && !finished && persist();
  window.addEventListener('online', online);
  scope.add(() => window.removeEventListener('online', online));

  mount(
    page,
    h(
      'header',
      { class: 'qz-head' },
      backLink(`#/class/${sid}`, lt('Leave quiz (answers are kept)')),
      h('div', { class: 'qz-head-row' }, h('div', {}, progressLine, saveState), timer),
    ),
    h('div', { class: 'qz-body' }, stage, nav),
  );
  tick();
  paint();
}
