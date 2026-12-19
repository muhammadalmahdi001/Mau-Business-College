import { t } from '../core/i18n.js';
// Quiz tab. Trainers build a quiz, open it, watch submissions and close it. Learners start an attempt,
// answers autosave while the timer runs, and the attempt is sent automatically when time is up.
import { h, mount, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtDuration, fmtDateTime } from '../core/format.js';
import { button, actionButton } from '../ui/button.js';
import { statusChip, chip } from '../ui/chip.js';
import { openDialog } from '../ui/modal.js';
import { textField, textArea, selectField, checkField, validate } from '../ui/field.js';
import { dataTable } from '../ui/table.js';
import { toast } from '../ui/toast.js';
import { empty } from '../ui/empty.js';
import { banner } from '../ui/banner.js';

import { lt } from '../learn/i18n.js';
export default function quiz(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const box = h('div', { class: 'stack' });
  let list = [],
    attempt = null,
    timer = null,
    resultsOpen = null;

  async function load() {
    list = (await c.api.get(`${S}/quizzes`)).quizzes;
    if (!attempt) draw();
  }

  // ---------- trainer
  function builder() {
    const title = textField(lt('Quiz title'), { required: true, maxlength: 200 });
    const secs = textField(lt('Time limit in seconds'), { type: 'number', value: '300', min: 10, max: 7200 });
    const shuffle = checkField(lt('Shuffle the order for each learner'), { checked: true });
    const qs = [];
    const qBox = h('div', { class: 'stack' });
    function addQ() {
      const text = textField(lt('Question'), { required: true });
      const type = selectField(
        lt('Type'),
        [
          { value: 'single', label: lt('Choose one') },
          { value: 'multiple', label: lt('Choose several') },
          { value: 'truefalse', label: lt('True or false') },
        ],
        { value: 'single' },
      );
      const opts = textArea(lt('Answers, one per line'), { rows: 3 });
      const correct = textField(lt('Correct answer number(s)'), {
        placeholder: lt('1 or 1,3 (true or false: type true or false)'),
      });
      const pts = textField(lt('Points'), { type: 'number', value: '1', min: 0, max: 100 });
      const wrap = h(
        'fieldset',
        {},
        h('legend', {}, lt('Question {a}', { a: qs.length + 1 })),
        text.el,
        type.el,
        opts.el,
        h('div', { class: 'form-grid' }, correct.el, pts.el),
      );
      qs.push({ text, type, opts, correct, pts, wrap });
      qBox.append(wrap);
    }
    addQ();
    let dlg;
    const submit = async () => {
      const ok = validate([
        { field: title, message: lt('Give the quiz a title.'), check: v => v.length >= 3 },
      ]);
      const questions = [];
      let good = ok;
      for (const q of qs) {
        const t = q.type.value();
        const lines = q.opts
          .value()
          .split('\n')
          .map(s => s.trim())
          .filter(Boolean);
        const corr =
          t === 'truefalse'
            ? [/^f/i.test(q.correct.value()) ? 'false' : 'true']
            : q.correct
                .value()
                .split(/[ ,]+/)
                .filter(Boolean)
                .map(n => 'o' + n);
        if (q.text.value().length < 3) {
          q.text.error(lt('Write the question.'));
          good = false;
          continue;
        }
        if (t !== 'truefalse' && lines.length < 2) {
          q.opts.error(lt('Write at least two answers.'));
          good = false;
          continue;
        }
        if (
          t !== 'truefalse' &&
          (!corr.length ||
            corr.some(
              x =>
                Number(x.slice(1)) < 1 ||
                Number(x.slice(1)) > lines.length ||
                Number.isNaN(Number(x.slice(1))),
            ))
        ) {
          q.correct.error(lt('Give the number of the right answer from the list.'));
          good = false;
          continue;
        }
        questions.push({
          text: q.text.value(),
          type: t,
          options: t === 'truefalse' ? undefined : lines,
          correct: corr,
          points: Number(q.pts.value()) || 1,
        });
      }
      if (!good) return;
      try {
        await c.api.post(`${S}/quizzes`, {
          title: title.value(),
          questions,
          timeLimitSec: Number(secs.value()) || 300,
          shuffle: shuffle.value(),
        });
        dlg.close();
        toast(lt('Quiz saved. Open it when you are ready.'), { tone: 'success' });
        load();
      } catch (e) {
        toast(e.plain, { tone: 'error' });
      }
    };
    dlg = openDialog({
      title: lt('New quiz'),
      wide: true,
      body: h(
        'div',
        {},
        h('div', { class: 'form-grid' }, title.el, secs.el),
        shuffle.el,
        qBox,
        button(lt('Add another question'), { icon: 'plus', onclick: addQ }),
      ),
      actions: [
        button(lt('Cancel'), { onclick: () => dlg.close() }),
        button(lt('Save quiz'), { kind: 'primary', onclick: submit }),
      ],
    });
  }

  async function showResults(q) {
    const r = await c.api.get(`${S}/quizzes/${q.id}/results`).catch(e => {
      toast(e.plain, { tone: 'error' });
      return null;
    });
    if (!r) return;
    const body = dataTable({
      caption: lt('Quiz results'),
      rows: r.attempts,
      emptyTitle: lt('No submissions yet'),
      columns: [
        { key: 'name', label: lt('Learner') },
        { key: 'score', label: lt('Score'), num: true, render: a => `${a.score} / ${a.max}` },
        { key: 'submittedAt', label: lt('Sent'), render: a => fmtDateTime(a.submittedAt) },
        { key: 'auto', label: lt('How'), render: a => (a.auto ? 'Time ran out' : 'Sent by learner') },
      ],
    });
    let dlg;
    dlg = openDialog({
      title: r.quiz.title + ': results',
      wide: true,
      body: body.el,
      actions: [button(lt('Close'), { kind: 'primary', onclick: () => dlg.close() })],
    });
  }

  function staffCard(q) {
    return h(
      'div',
      { class: 'card card-flat stack' },
      h(
        'div',
        { class: 'row' },
        h('h3', {}, q.title),
        h('span', { class: 'spacer' }),
        statusChip(
          q.status === 'draft' ? 'draft' : q.status === 'open' ? 'open' : 'closed',
          q.status === 'draft' ? 'Not opened' : q.status === 'open' ? 'Open' : 'Closed',
        ),
      ),
      h(
        'p',
        { class: 'muted small' },
        lt('{a} questions · {b} limit', { a: q.questions, b: fmtDuration((q.timeLimitSec || 0) * 1000) }),
      ),
      h(
        'div',
        { class: 'row' },
        q.status === 'draft'
          ? actionButton(
              'Open the quiz',
              async () => {
                await c.api.post(`${S}/quizzes/${q.id}/open`);
                load();
              },
              { kind: 'primary', small: true, icon: 'play' },
            )
          : null,
        q.status === 'open'
          ? actionButton(
              'Close the quiz',
              async () => {
                await c.api.post(`${S}/quizzes/${q.id}/close`);
                load();
              },
              { small: true, icon: 'stop' },
            )
          : null,
        button(lt('See results'), { small: true, icon: 'chart', onclick: () => showResults(q) }),
      ),
    );
  }

  // ---------- learner
  async function begin(q) {
    const a = await c.api.post(`${S}/quizzes/${q.id}/begin`);
    attempt = { q, ...a, answers: a.answers || {} };
    drawAttempt();
  }
  function drawAttempt() {
    const a = attempt;
    const saveSoon = debounce(
      () => c.api.put(`${S}/quizzes/${a.q.id}/progress`, { answers: a.answers }).catch(() => {}),
      800,
    );
    const clock = h('div', { class: 'timer-display', role: 'timer', 'aria-label': lt('Time left') });
    const offset = a.serverNow - Date.now();
    const tick = () => {
      const left = Math.max(0, a.deadline - (Date.now() + offset));
      clock.textContent = fmtDuration(left);
      clock.classList.toggle('is-low', left < 30000);
      if (left <= 0) {
        clearInterval(timer);
        submit(true);
      }
    };
    clearInterval(timer);
    timer = setInterval(tick, 500);
    tick();
    const form = h(
      'div',
      { class: 'stack' },
      a.questions.map((qq, i) =>
        h(
          'fieldset',
          {},
          h(
            'legend',
            {},
            `${i + 1}. ${qq.text}`,
            h('span', { class: 'faint' }, ` (${qq.points} ${qq.points === 1 ? 'point' : 'points'})`),
          ),
          h(
            'div',
            { class: 'option-list' },
            qq.options.map(o => {
              const multi = qq.type === 'multiple';
              const cur = [].concat(a.answers[qq.id] ?? []);
              return h(
                'label',
                { class: 'option' },
                h('input', {
                  type: multi ? 'checkbox' : 'radio',
                  name: 'q-' + qq.id,
                  value: o.id,
                  checked: cur.includes(o.id),
                  onchange: e => {
                    const now = multi
                      ? [...form.querySelectorAll(`input[name="q-${qq.id}"]:checked`)].map(x => x.value)
                      : [e.target.value];
                    a.answers[qq.id] = now;
                    saveSoon();
                  },
                }),
                o.text,
              );
            }),
          ),
        ),
      ),
    );
    let sending = false;
    async function submit(auto) {
      if (sending) return;
      sending = true;
      clearInterval(timer);
      try {
        const r = await c.api.post(`${S}/quizzes/${a.q.id}/submit`, { answers: a.answers });
        attempt = null;
        mount(
          box,
          banner(
            'covered',
            auto ? lt('Time is up. Your answers were sent.') : lt('Your answers were sent.'),
            lt('Receipt: {a}', { a: r.receipt }),
          ),
          button(lt('Back to quizzes'), { onclick: load }),
        );
      } catch (e) {
        sending = false;
        toast(e.plain, { tone: 'error' });
      }
    }
    mount(
      box,
      h('div', { class: 'row' }, h('h3', {}, a.q.title), h('span', { class: 'spacer' }), clock),
      form,
      h(
        'div',
        { class: 'row' },
        actionButton('Send my answers', () => submit(false), { kind: 'primary', icon: 'send' }),
        h('span', { class: 'small muted' }, lt('Answers are saved as you go.')),
      ),
    );
  }
  function learnerCard(q) {
    return h(
      'div',
      { class: 'card card-flat stack' },
      h('h3', {}, q.title),
      h(
        'p',
        { class: 'muted small' },
        lt('{a} questions · {b} limit', { a: q.questions, b: fmtDuration((q.timeLimitSec || 0) * 1000) }),
      ),
      q.mine?.submittedAt
        ? chip(lt('Sent'), 'covered', 'check')
        : q.status === 'open'
          ? actionButton(q.mine ? 'Carry on with the quiz' : 'Start the quiz', () => begin(q), {
              kind: 'primary',
              icon: 'play',
            })
          : statusChip('closed', 'Closed'),
    );
  }

  function draw() {
    const items = c.isStaff ? list : list.filter(q => q.status !== 'draft');
    mount(
      box,
      c.isStaff ? button(lt('New quiz'), { kind: 'primary', icon: 'plus', onclick: builder }) : null,
      items.length
        ? items.map(c.isStaff ? staffCard : learnerCard)
        : empty({
            icon: 'quiz',
            title: lt('No quizzes yet'),
            text: c.isStaff
              ? lt('Build a quiz and open it when learners are ready.')
              : lt('A quiz appears here when the trainer opens one.'),
          }),
    );
  }
  c.on('quiz.opened', () => {
    load();
    c.badge('quiz', 1);
    toast(lt('A quiz is open.'));
  });
  c.on('quiz.closed', load);
  return {
    id: 'quiz',
    title: t('room.tab.quiz'),
    el: box,
    start: load,
    shown: () => {
      if (!attempt) load();
    },
    stop: () => clearInterval(timer),
  };
}
