import { t } from '../core/i18n.js';
// Engage tab: raised hands (queue), questions with votes and answers, pace signals, reactions, and a quick check for trainers.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtTime } from '../core/format.js';
import { button, actionButton } from '../ui/button.js';
import { chip } from '../ui/chip.js';
import { textField, validate } from '../ui/field.js';
import { formDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { empty } from '../ui/empty.js';
import { card } from '../ui/misc.js';

import { lt } from '../learn/i18n.js';
const SIGNALS = [
  ['faster', lt('Go faster'), 'chevron-right'],
  ['slower', lt('Go slower'), 'chevron-left'],
  ['confused', lt('I am lost'), 'info'],
  ['break', lt('Need a break'), 'pause'],
  ['agree', lt('I agree'), 'check'],
  ['agree', lt('I agree'), 'check'],
];

export default function engage(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const handBox = h('div'),
    qBox = h('div'),
    paceBox = h('div'),
    quickBox = h('div');
  let queue = [],
    questions = [],
    counts = {};

  const askInput = h('input', {
    class: 'input',
    placeholder: lt('Ask a question'),
    maxlength: 400,
    'aria-label': lt('Your question'),
  });
  const ask = h(
    'form',
    {
      class: 'composer',
      onsubmit: async e => {
        e.preventDefault();
        if (askInput.value.trim().length < 3) {
          toast(lt('Write at least 3 characters.'), { tone: 'error' });
          return;
        }
        try {
          await c.api.post(`${S}/questions`, { text: askInput.value.trim() });
          askInput.value = '';
        } catch (err) {
          toast(err.plain, { tone: 'error' });
        }
      },
    },
    askInput,
    button(lt('Ask'), { kind: 'primary', type: 'submit', icon: 'send' }),
  );

  function drawHands() {
    mount(
      handBox,
      h('h3', {}, lt('Raised hands ({a})', { a: queue.length })),
      queue.length
        ? h(
            'ol',
            { class: 'rows' },
            queue.map(q =>
              h(
                'li',
                {},
                h(
                  'div',
                  { class: 'grow' },
                  h('div', { class: 'title' }, q.name || q.displayName || q.userId),
                  h('div', { class: 'sub' }, 'Raised at ' + fmtTime(q.raisedAt || q.ts)),
                ),
                c.isStaff
                  ? actionButton(
                      'Call on them',
                      async () => {
                        await c.api.post(`${S}/hand/${q.userId}/ack`);
                        await c.api.post(`${S}/speaking/${q.userId}/grant`).catch(() => {});
                      },
                      { small: true, kind: 'primary' },
                    )
                  : null,
              ),
            ),
          )
        : h('p', { class: 'muted' }, lt('No hands are up.')),
    );
  }
  function drawQuestions() {
    mount(
      qBox,
      h('h3', {}, lt('Questions')),
      ask,
      questions.length
        ? h(
            'ul',
            { class: 'rows' },
            [...questions]
              .sort((a, b) => b.votes - a.votes || a.createdAt - b.createdAt)
              .map(q =>
                h(
                  'li',
                  {},
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, q.text),
                    h('div', { class: 'sub' }, `${q.name} · ${fmtTime(q.createdAt)}`),
                    q.answer ? h('div', { class: 'sub' }, 'Answer: ' + q.answer) : null,
                  ),
                  button(lt('Me too ({a})', { a: q.votes || 0 }), {
                    small: true,
                    icon: 'plus',
                    onclick: () =>
                      c.api.post(`${S}/questions/${q.id}/vote`).catch(e => toast(e.plain, { tone: 'error' })),
                  }),
                  c.isStaff && q.status !== 'answered'
                    ? button(lt('Answer'), {
                        small: true,
                        kind: 'primary',
                        onclick: async () => {
                          const v = await formDialog({
                            title: lt('Answer this question'),
                            text: q.text,
                            fields: [
                              { name: 'answer', label: lt('Written answer (optional)'), multiline: true },
                            ],
                            submitLabel: 'Mark as answered',
                          });
                          if (v)
                            c.api
                              .post(`${S}/questions/${q.id}/answer`, { answer: v.answer || undefined })
                              .catch(e => toast(e.plain, { tone: 'error' }));
                        },
                      })
                    : q.status === 'answered'
                      ? chip(lt('Answered'), 'covered', 'check')
                      : null,
                ),
              ),
          )
        : h('p', { class: 'muted' }, lt('No questions yet. Ask the first one.')),
    );
  }
  function drawPace() {
    mount(
      paceBox,
      h('h3', {}, lt('How is the pace?')),
      h(
        'div',
        { class: 'row' },
        SIGNALS.map(([sig, label, ic]) =>
          button(label, {
            small: true,
            icon: ic,
            onclick: () =>
              c.api
                .post(`${S}/feedback-signal`, { signal: sig })
                .then(() => toast(lt('Sent. Thank you.'), { tone: 'success' }))
                .catch(e => toast(e.plain, { tone: 'error' })),
          }),
        ),
      ),
      c.isStaff
        ? h(
            'p',
            { class: 'muted small', style: { marginTop: '8px' } },
            SIGNALS.map(([s, l]) => `${l}: ${counts[s] || 0}`).join(' · '),
          )
        : null,
    );
  }
  function drawQuick() {
    if (!c.isStaff) {
      mount(quickBox);
      return;
    }
    mount(
      quickBox,
      card(
        lt('Quick check'),
        h(
          'div',
          { class: 'stack' },
          h('p', { class: 'muted' }, lt('Ask one question and see answers straight away.')),
          button(lt('Ask a quick question'), { icon: 'quiz', onclick: quick }),
        ),
      ),
    );
  }
  async function quick() {
    const v = await formDialog({
      title: lt('Quick check'),
      submitLabel: 'Send to everyone',
      fields: [
        { name: 'text', label: lt('Question'), required: true, minLength: 3 },
        {
          name: 'options',
          label: lt('Answers, one per line (first is correct)'),
          multiline: true,
          rows: 4,
          required: true,
        },
      ],
    });
    if (!v) return;
    const options = v.options
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean);
    if (options.length < 2) {
      toast(lt('Write at least two answers.'), { tone: 'error' });
      return;
    }
    try {
      await c.api.post(`${S}/quick-check`, { text: v.text, type: 'single', options, correct: ['o1'] });
      toast(lt('Quick check sent.'), { tone: 'success' });
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }

  async function load() {
    const [hd, qs] = await Promise.all([c.api.get(`${S}/hand`), c.api.get(`${S}/questions`)]);
    queue = hd.queue;
    questions = qs.questions;
    drawHands();
    drawQuestions();
    drawPace();
    drawQuick();
    if (c.isStaff) {
      const p = await c.api.get(`${S}/pace`).catch(() => null);
      if (p) {
        counts = { faster: p.faster, slower: p.slower, confused: p.confused, break: p.breakVotes };
        drawPace();
      }
    }
  }
  c.on('hand.queue', d => {
    queue = d.queue || [];
    drawHands();
    if (c.isStaff && queue.length) c.badge('engage', queue.length);
  });
  c.on('question.new', load);
  c.on('question.answered', load);
  c.on('feedback.counts', d => {
    counts = d.counts || d;
    drawPace();
  });
  c.on('reaction', d => {
    const f = h(
      'div',
      { class: 'floaty', 'aria-hidden': 'true', style: { right: 24 + Math.random() * 120 + 'px' } },
      d.emoji,
    );
    document.body.append(f);
    setTimeout(() => f.remove(), 2400);
  });
  return {
    id: 'engage',
    title: t('room.tab.engage'),
    el: h('div', { class: 'stack' }, handBox, qBox, paceBox, quickBox),
    start: load,
    shown: load,
  };
}
