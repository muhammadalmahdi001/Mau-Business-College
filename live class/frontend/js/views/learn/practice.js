// Practise: questions that are due for another look (spaced review), the outcomes I am weakest on, a plan to catch up on
// missed classes, and a set of questions I got wrong. Rating how well I remembered an answer schedules when it comes back.
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card, pageHead } from '../../ui/misc.js';
import { button } from '../../ui/button.js';
import { tabs } from '../../ui/tabs.js';
import { progress } from '../../ui/progress.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { grid, when } from '../../tools/kit.js';
import { navigate } from '../../core/router.js';

const note = t => h('p', { class: 'muted' }, t);
const RECALL = [
  [0, lt('Blank')],
  [1, lt('Wrong, but it looked familiar')],
  [2, lt('Wrong, close')],
  [3, lt('Right, with effort')],
  [4, lt('Right, after a pause')],
  [5, lt('Right, easily')],
];

// ---------- 1. Due now: one card at a time ----------
async function dueNow() {
  const [due, retest] = await Promise.all([
    api.get('/api/v1/b4/support/review/due'),
    api.get('/api/v1/b4/support/retest-set').catch(() => ({ items: [] })),
  ]);
  const queue = [...(due.due || [])];
  const total = queue.length;
  const answerFor = c =>
    (retest.items || []).find(
      i => i.text === c.text || String(i.text || '').startsWith(String(c.text || '').slice(0, 40)),
    )?.correct;
  const box = h('div', { class: 'stack' });
  let done = 0;
  const draw = () => {
    if (!queue.length) {
      box.replaceChildren(
        total
          ? h(
              'div',
              { class: 'stack' },
              h('h3', {}, lt('All done for now.')),
              note(lt('You reviewed {a} questions. They come back when it is time.', { a: done })),
            )
          : h(
              'div',
              { class: 'stack' },
              h('h3', {}, lt('Nothing is due.')),
              note(
                lt('{a} questions are scheduled for later. Come back tomorrow.', { a: due.scheduled ?? 0 }),
              ),
            ),
      );
      return;
    }
    const c = queue[0];
    const answer = answerFor(c);
    const reveal = h('div', { class: 'stack', hidden: true });
    const show = button(lt('Show the answer'), {
      kind: 'primary',
      onclick: () => {
        reveal.hidden = false;
        show.hidden = true;
        reveal.focus();
      },
    });
    reveal.append(
      answer
        ? h('p', {}, h('strong', {}, lt('Answer: ')), answer)
        : note(lt('Check your notes or the replay for the answer.')),
      h('p', { id: 'rate-q' }, lt('How well did you remember?')),
      h(
        'div',
        { class: 'row-actions', role: 'group', 'aria-labelledby': 'rate-q' },
        RECALL.map(([q, label]) =>
          button(`${q} · ${label}`, {
            small: true,
            kind: q >= 3 ? 'primary' : undefined,
            onclick: () => grade(c, q),
          }),
        ),
      ),
    );
    reveal.tabIndex = -1;
    box.replaceChildren(
      progress({
        value: total ? done / total : 0,
        label: lt('Reviewed'),
        detail: lt('{a} of {b}', { a: done, b: total }),
      }),
      h(
        'div',
        { class: 'card flashcard' },
        note(c.quiz),
        h('p', { class: 'flash-q' }, c.text),
        note(lt('Reviewed {a} times. Last gap {b} days.', { a: c.reps ?? 0, b: c.intervalDays ?? 0 })),
        show,
        reveal,
      ),
    );
  };
  async function grade(c, quality) {
    try {
      await api.post('/api/v1/b4/support/review/grade', { quizId: c.quizId, qid: c.qid, quality });
      queue.shift();
      done++;
      draw();
    } catch (e) {
      toast(e.plain || e.message, { tone: 'error' });
    }
  }
  draw();
  return box;
}

// ---------- 2. Weak outcomes ----------
async function weak() {
  const r = await api.get('/api/v1/b4/support/weak-outcomes');
  return h(
    'div',
    { class: 'stack' },
    note(lt('The learning outcomes where your quiz answers were weakest, and the classes to watch again.')),
    grid(
      r.outcomes || [],
      [
        { label: lt('Outcome'), get: x => x.outcome },
        { label: lt('My score'), get: x => (x.pct == null ? '—' : `${x.pct}%`) },
        { label: lt('Questions'), get: x => x.questions },
        {
          label: lt('Classes to revisit'),
          get: x => (Array.isArray(x.classes) ? x.classes.join(', ') : x.classes),
        },
      ],
      { emptyText: lt('Nothing stands out. Your answers are even across outcomes.') },
    ),
  );
}

// ---------- 3. Catch-up plan ----------
async function catchUp() {
  const r = await api.get('/api/v1/b4/support/catch-up');
  const items = r.items || [];
  return h(
    'div',
    { class: 'stack' },
    items.length
      ? h(
          'p',
          {},
          lt('About {a} minutes in all.', {
            a: r.totalMin ?? items.reduce((n, x) => n + (x.estMin || 0), 0),
          }),
        )
      : null,
    grid(
      items,
      [
        { label: lt('Class date'), get: x => when(x.at) },
        { label: lt('Class'), get: x => x.title },
        { label: lt('Replay'), get: x => (x.replay ? lt('Yes') : lt('No replay')) },
        { label: lt('Files'), get: x => x.materials },
        { label: lt('Outcomes'), get: x => (Array.isArray(x.covered) ? x.covered.join(', ') : x.covered) },
        { label: lt('Minutes'), get: x => x.estMin },
      ],
      { emptyText: lt('You have not missed anything. Nothing to catch up on.') },
    ),
    items.length ? button(lt('Open replays'), { onclick: () => navigate('/replays') }) : null,
  );
}

// ---------- 4. Questions I got wrong ----------
async function wrongSet() {
  const r = await api.get('/api/v1/b4/support/retest-set');
  return h(
    'div',
    { class: 'stack' },
    note(lt('Every question you got wrong, with the right answer, to read before the next quiz.')),
    grid(
      r.items || [],
      [
        { label: lt('Quiz'), get: x => x.quiz },
        { label: lt('Question'), get: x => x.text },
        { label: lt('My answer'), get: x => x.mine },
        { label: lt('Right answer'), get: x => x.correct },
      ],
      { emptyText: lt('No wrong answers to practise.') },
    ),
  );
}

export default async function practice({ root }) {
  const sections = [
    { id: 'due', label: lt('Due now'), build: dueNow },
    { id: 'weak', label: lt('Weak outcomes'), build: weak },
    { id: 'catch', label: lt('Catch up'), build: catchUp },
    { id: 'wrong', label: lt('Questions I got wrong'), build: wrongSet },
  ];
  const panel = h('div', { class: 'stack', role: 'tabpanel' });
  const strip = tabs(
    sections.map(s => ({ id: s.id, label: s.label })),
    { selected: 'due', label: lt('Practice sections'), idPrefix: 'pr', onselect: draw },
  );
  Object.entries(strip.panelAttrs || {}).forEach(([k, v]) => panel.setAttribute(k, v));
  async function draw(id = 'due') {
    panel.replaceChildren(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
    try {
      panel.replaceChildren(await sections.find(s => s.id === id).build());
    } catch (e) {
      panel.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  }
  root.append(
    pageHead({ title: lt('Practise'), lede: lt('A few minutes a day beats a long night before the test.') }),
    card(lt('Spaced review'), h('div', { class: 'stack' }, strip.el, panel)),
  );
  draw('due');
}
