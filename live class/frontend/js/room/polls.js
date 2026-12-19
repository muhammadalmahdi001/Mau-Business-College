import { t } from '../core/i18n.js';
// Polls tab. Trainers create, open, close, release and export polls and watch results live;
// learners answer the open poll and see results when released.
import { h, mount, download } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { button, actionButton } from '../ui/button.js';
import { statusChip, chip } from '../ui/chip.js';
import { openDialog } from '../ui/modal.js';
import { textField, selectField, checkField, textArea, validate } from '../ui/field.js';
import { toast } from '../ui/toast.js';
import { empty } from '../ui/empty.js';
import { fmtDuration } from '../core/format.js';

import { lt } from '../learn/i18n.js';
export default function polls(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const box = h('div', { class: 'stack' });
  let list = [],
    results = {},
    mine = {},
    ticking = null;

  async function load() {
    list = (await c.api.get(`${S}/polls`)).polls;
    if (!c.isStaff) {
      for (const p of list.filter(x => x.status === 'open' || x.resultsReleased)) {
        const v = await c.api.get(`${S}/polls/${p.id}/view`).catch(() => null);
        if (v) mine[p.id] = v.mine;
        if (p.resultsReleased || p.status === 'closed')
          results[p.id] = await c.api.get(`${S}/polls/${p.id}/results`).catch(() => null);
      }
    } else
      for (const p of list) results[p.id] = await c.api.get(`${S}/polls/${p.id}/results`).catch(() => null);
    draw();
  }

  function bars(p) {
    const r = results[p.id];
    if (!r) return null;
    const total = r.results.total || 0;
    return h(
      'div',
      {},
      (r.results.byOption || []).map(o =>
        h(
          'div',
          { class: 'result-bar' },
          h(
            'div',
            { class: 'row' },
            h('span', {}, o.text, r.correct?.includes(o.id) ? ' ✓' : ''),
            h('span', { class: 'spacer' }),
            h(
              'span',
              { class: 'num' },
              `${o.count}${total ? ` (${Math.round((o.count / total) * 100)}%)` : ''}`,
            ),
          ),
          h(
            'div',
            {
              class: 'track',
              role: 'img',
              'aria-label': lt('{a}: {b} of {c}', { a: o.text, b: o.count, c: total }),
            },
            h('div', {
              class: ['fill', r.correct?.includes(o.id) && 'correct'],
              style: { width: (total ? (o.count / total) * 100 : 0) + '%' },
            }),
          ),
        ),
      ),
      h('p', { class: 'small muted' }, `${total} ${total === 1 ? 'answer' : 'answers'}`),
    );
  }

  function learnerCard(p) {
    const done = !!mine[p.id];
    if (p.status !== 'open')
      return h(
        'div',
        { class: 'card card-flat' },
        h('h3', {}, p.title),
        statusChip('closed', 'Closed'),
        p.resultsReleased ? bars(p) : h('p', { class: 'muted' }, lt('Results have not been shared.')),
      );
    if (done)
      return h(
        'div',
        { class: 'card card-flat' },
        h('h3', {}, p.title),
        chip(lt('Answer sent'), 'covered', 'check'),
        p.resultsReleased ? bars(p) : null,
      );
    const multi = p.type === 'multiple';
    const name = 'poll-' + p.id;
    const short =
      p.type === 'short'
        ? h('textarea', { class: 'textarea', rows: 3, 'aria-label': lt('Your answer') })
        : null;
    const opts =
      p.type === 'short'
        ? []
        : p.type === 'truefalse'
          ? [
              { id: 'true', text: lt('True') },
              { id: 'false', text: lt('False') },
            ]
          : p.options;
    const clientToken = crypto.randomUUID();
    const list = h(
      'div',
      { class: 'option-list', role: multi ? 'group' : 'radiogroup', 'aria-label': p.title },
      opts.map(o =>
        h(
          'label',
          { class: 'option' },
          h('input', { type: multi ? 'checkbox' : 'radio', name, value: o.id }),
          o.text,
        ),
      ),
    );
    const left = h('span', { class: 'timer-display', 'aria-live': 'off' });
    if (p.closesAt) {
      const t = () => {
        const s = Math.max(0, Math.round((p.closesAt - Date.now()) / 1000));
        left.textContent = fmtDuration(s * 1000);
        left.classList.toggle('is-low', s < 10);
      };
      t();
      c.on('tick', t);
    }
    return h(
      'div',
      { class: 'card card-flat card-accent stack' },
      h(
        'div',
        { class: 'row' },
        h('h3', {}, p.title),
        h('span', { class: 'spacer' }),
        p.closesAt ? left : null,
      ),
      short || list,
      actionButton(
        'Send my answer',
        async () => {
          const choices = [...list.querySelectorAll('input:checked')].map(i => i.value);
          if (!short && !choices.length) {
            toast(lt('Choose an answer first.'), { tone: 'error' });
            return;
          }
          if (short && !short.value.trim()) {
            toast(lt('Write your answer first.'), { tone: 'error' });
            return;
          }
          await c.api.post(
            `${S}/polls/${p.id}/submit`,
            short ? { answer: short.value.trim(), clientToken } : { choices, clientToken },
          );
          toast(lt('Answer sent.'), { tone: 'success' });
          load();
        },
        { kind: 'primary' },
      ),
    );
  }

  function staffCard(p) {
    const open = p.status === 'open';
    return h(
      'div',
      { class: 'card card-flat stack' },
      h(
        'div',
        { class: 'row' },
        h('h3', {}, p.title),
        h('span', { class: 'spacer' }),
        statusChip(
          p.status === 'draft' ? 'draft' : open ? 'open' : 'closed',
          p.status === 'draft' ? 'Not opened' : open ? 'Open' : 'Closed',
        ),
      ),
      bars(p),
      h(
        'div',
        { class: 'row' },
        p.status === 'draft'
          ? actionButton(
              'Open for answers',
              async () => {
                await c.api.post(`${S}/polls/${p.id}/open`);
                load();
              },
              { kind: 'primary', small: true, icon: 'play' },
            )
          : null,
        open
          ? actionButton(
              'Close the poll',
              async () => {
                await c.api.post(`${S}/polls/${p.id}/close`);
                load();
              },
              { small: true, icon: 'stop' },
            )
          : null,
        p.status === 'closed' && !p.resultsReleased
          ? actionButton(
              'Share results',
              async () => {
                await c.api.post(`${S}/polls/${p.id}/release`);
                load();
              },
              { small: true, icon: 'eye' },
            )
          : null,
        p.resultsReleased ? chip(lt('Results shared'), 'covered', 'check') : null,
        actionButton(
          'Results (Excel)',
          async () => download(`poll-${p.id}.xlsx`, await c.api.blob(`${S}/polls/${p.id}/b8/results.xlsx`)),
          { small: true, icon: 'download' },
        ),
      ),
    );
  }

  function create() {
    const title = textField(lt('Question'), { required: true, maxlength: 300 });
    const type = selectField(
      lt('Type'),
      [
        { value: 'single', label: lt('Choose one') },
        { value: 'multiple', label: lt('Choose several') },
        { value: 'truefalse', label: lt('True or false') },
        { value: 'short', label: lt('Short written answer') },
      ],
      { value: 'single' },
    );
    const options = textArea(lt('Answers, one per line'), {
      rows: 4,
      hint: lt('Tick which are correct below. Leave empty for true/false or short answer.'),
    });
    const correct = textField(lt('Correct answer numbers (optional)'), {
      placeholder: lt('For example 1 or 1,3'),
      hint: lt('Number of the line(s) above. Leave empty for no right answer.'),
    });
    const secs = textField(lt('Time limit in seconds (optional)'), {
      type: 'number',
      min: 10,
      max: 3600,
      placeholder: '60',
    });
    const anon = checkField(lt('Hide who answered'), { hint: lt('Trainers see counts only.') });
    let dlg;
    const submit = async () => {
      const lines = options
        .value()
        .split('\n')
        .map(s => s.trim())
        .filter(Boolean);
      const t = type.value();
      const rules = [
        {
          field: title,
          message: lt('Write the question (at least 3 characters).'),
          check: v => v.length >= 3,
        },
      ];
      if (t === 'single' || t === 'multiple')
        rules.push({
          field: options,
          message: lt('Write at least two answers.'),
          check: () => lines.length >= 2,
        });
      if (!validate(rules)) return;
      const body = { title: title.value(), type: t, anonymous: anon.value() };
      if (t === 'single' || t === 'multiple') body.options = lines;
      if (t === 'truefalse')
        body.correct = correct.value() ? [/^f/i.test(correct.value()) ? 'false' : 'true'] : undefined;
      else if (correct.value())
        body.correct = correct
          .value()
          .split(/[ ,]+/)
          .map(n => 'o' + n)
          .filter(x => /^o\d+$/.test(x));
      if (secs.value()) body.durationSec = Number(secs.value());
      try {
        await c.api.post(`${S}/polls`, body);
        dlg.close();
        toast(lt('Poll created. Open it when you are ready.'), { tone: 'success' });
        load();
      } catch (e) {
        toast(e.plain, { tone: 'error' });
      }
    };
    dlg = openDialog({
      title: lt('New poll'),
      body: h('div', {}, title.el, type.el, options.el, correct.el, secs.el, anon.el),
      actions: [
        button(lt('Cancel'), { onclick: () => dlg.close() }),
        button(lt('Create poll'), { kind: 'primary', onclick: submit }),
      ],
    });
  }

  function draw() {
    const items = c.isStaff ? list : list.filter(p => p.status !== 'draft');
    mount(
      box,
      c.isStaff
        ? h(
            'div',
            { class: 'row' },
            button(lt('New poll'), { kind: 'primary', icon: 'plus', onclick: create }),
            actionButton(
              'All results (CSV)',
              async () =>
                download(`polls-${c.sid}.csv`, await c.api.text(`${S}/polls-report.csv`), 'text/csv'),
              { icon: 'download' },
            ),
          )
        : null,
      items.length
        ? items.map(c.isStaff ? staffCard : learnerCard)
        : empty({
            icon: 'poll',
            title: lt('No polls yet'),
            text: c.isStaff
              ? lt('Create a poll to ask the class something.')
              : lt('The trainer can open a poll at any time. It will appear here.'),
          }),
    );
  }
  c.on('poll.opened', () => {
    load();
    c.badge('polls', 1);
    toast(lt('A new poll is open.'));
  });
  c.on('poll.closed', load);
  c.on('poll.results', load);
  c.on('poll.count', () => c.isStaff && load());
  const tick = setInterval(() => c.emit('tick'), 1000);
  return {
    id: 'polls',
    title: t('room.tab.polls'),
    el: box,
    start: load,
    shown: load,
    stop: () => clearInterval(tick),
  };
}
