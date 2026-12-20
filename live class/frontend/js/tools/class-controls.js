// Controls a trainer needs while a class is running. Each screen is written for its job:
//   Exam mode, Announcements, Chat control (slow mode and timeouts), Poll queue, Breakout rooms.
import { h, clear } from '../core/dom.js';
import { relative } from '../core/format.js';
import { card } from '../ui/misc.js';
import { actionButton, button } from '../ui/button.js';
import { chip } from '../ui/chip.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';
import { grid, num, run } from './kit.js';

export default function classControls(c) {
  const S = `/api/v1/sessions/${c.sid}`;

  // ------------------------------------------------------------ Exam mode
  function examScreen() {
    const box = h('div', { class: 'stack' });
    const note = h('input', {
      class: 'input',
      type: 'text',
      maxlength: '200',
      placeholder: lt('For example: Closed book, 40 minutes'),
      'aria-label': lt('Note for students'),
    });
    const load = () =>
      run(
        box,
        () => c.api.get(`${S}/b3/exam-mode`),
        r => {
          box.append(
            r.on
              ? h(
                  'div',
                  { class: 'stack' },
                  chip(lt('Exam mode is on'), 'problem', 'lock'),
                  h('p', {}, lt('Started {a}.', { a: relative(r.since) }), r.note ? ' ' + r.note : ''),
                  h(
                    'p',
                    { class: 'muted' },
                    lt(
                      'Chat is closed for students until you switch it off. The earlier chat setting comes back.',
                    ),
                  ),
                  actionButton(
                    lt('End exam mode'),
                    async () => {
                      await c.api.post(`${S}/b3/exam-mode/off`, {});
                      toast(lt('Exam mode ended'), { tone: 'success' });
                      load();
                    },
                    { kind: 'primary' },
                  ),
                )
              : h(
                  'div',
                  { class: 'stack' },
                  chip(lt('Exam mode is off'), 'neutral', 'check'),
                  h(
                    'p',
                    { class: 'muted' },
                    lt(
                      'Closes student chat and records that the class was held as an exam. It can only be started while the class is live.',
                    ),
                  ),
                  h(
                    'label',
                    { class: 'field' },
                    h('span', { class: 'field-label' }, lt('Note for students (optional)')),
                    note,
                  ),
                  actionButton(
                    lt('Start exam mode'),
                    async () => {
                      if (
                        !(await confirmDialog({
                          title: lt('Start exam mode?'),
                          text: lt('Student chat will close for everyone.'),
                          confirmLabel: lt('Start exam mode'),
                          danger: true,
                        }))
                      )
                        return;
                      await c.api.post(
                        `${S}/b3/exam-mode/on`,
                        note.value.trim() ? { note: note.value.trim() } : {},
                      );
                      toast(lt('Exam mode started'), { tone: 'success' });
                      load();
                    },
                    { kind: 'danger', icon: 'lock' },
                  ),
                ),
          );
        },
      );
    load();
    return card(lt('Exam mode'), box);
  }

  // ------------------------------------------------------------ Announcements
  function announceScreen() {
    const text = h('textarea', {
      class: 'input',
      rows: '3',
      maxlength: '500',
      'aria-label': lt('Announcement'),
    });
    const mins = num(lt('Send after (minutes)'), { value: 5, min: 0, max: 600 });
    const list = h('div');
    const load = () =>
      run(
        list,
        () => c.api.get(`${S}/b3/announcements`),
        r => {
          list.append(
            grid(
              r.items || [],
              [
                { label: lt('Message'), get: a => a.text },
                {
                  label: lt('Goes out'),
                  get: a =>
                    a.status === 'queued'
                      ? relative(a.dueAt)
                      : new Date(a.dueAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                },
                {
                  label: lt('State'),
                  get: a =>
                    chip(
                      a.status === 'queued'
                        ? lt('Waiting')
                        : a.status === 'cancelled'
                          ? lt('Cancelled')
                          : lt('Sent'),
                      a.status === 'queued' ? 'waiting' : a.status === 'cancelled' ? 'neutral' : 'covered',
                      a.status === 'queued' ? 'clock' : 'check',
                    ),
                },
                {
                  label: '',
                  get: a =>
                    a.status === 'queued'
                      ? button(lt('Cancel'), {
                          small: true,
                          onclick: async () => {
                            await c.api.del(`${S}/b3/announcements/${a.id}`);
                            load();
                          },
                        })
                      : '',
                },
              ],
              { emptyText: lt('No announcements yet.') },
            ),
          );
        },
      );
    const send = async () => {
      const t = text.value.trim();
      if (!t) return toast(lt('Write the announcement first.'), { tone: 'error' });
      await c.api.post(`${S}/b3/announcements`, { text: t, afterMin: mins.value() ?? 0 });
      text.value = '';
      toast(lt('Announcement scheduled'), { tone: 'success' });
      load();
    };
    load();
    return h(
      'div',
      { class: 'stack' },
      card(
        lt('Schedule an announcement'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt(
              'Everyone in the class sees it as a banner. Use it for breaks, deadlines and reminders. Up to 20 can wait at once.',
            ),
          ),
          h('label', { class: 'field' }, h('span', { class: 'field-label' }, lt('Message')), text),
          mins.el,
          actionButton(lt('Schedule'), send, { kind: 'primary', icon: 'bell' }),
        ),
      ),
      card(lt('Scheduled and sent'), list),
    );
  }

  // ------------------------------------------------------------ Chat control
  function chatScreen() {
    const slow = h('div'),
      timeouts = h('div');
    const secs = num(lt('Seconds between messages'), { value: 0, min: 0, max: 300 });
    const loadSlow = () =>
      run(
        slow,
        () => c.api.get(`${S}/b5/slow-mode`),
        r => {
          secs.input.value = r.seconds;
          slow.append(
            h(
              'div',
              { class: 'stack' },
              h(
                'p',
                {},
                r.seconds
                  ? lt('Slow mode is on: students can post once every {a} seconds.', { a: r.seconds })
                  : lt('Slow mode is off.'),
              ),
              h(
                'div',
                { class: 'row' },
                secs.el,
                actionButton(
                  lt('Save'),
                  async () => {
                    await c.api.put(`${S}/b5/slow-mode`, { seconds: secs.value() ?? 0 });
                    toast(lt('Saved'), { tone: 'success' });
                    loadSlow();
                  },
                  { kind: 'primary' },
                ),
                actionButton(lt('Turn off'), async () => {
                  await c.api.put(`${S}/b5/slow-mode`, { seconds: 0 });
                  loadSlow();
                }),
              ),
            ),
          );
        },
      );
    const loadTimeouts = () =>
      run(
        timeouts,
        () => c.api.get(`${S}/b7/chat-timeouts`),
        r =>
          timeouts.append(
            grid(
              r.rows || [],
              [
                { label: lt('Student'), get: t => t.name },
                { label: lt('Warnings'), get: t => t.strikes },
                {
                  label: lt('Muted until'),
                  get: t => new Date(t.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                },
                {
                  label: '',
                  get: t =>
                    button(lt('Let them chat again'), {
                      small: true,
                      onclick: async () => {
                        await c.api.post(`${S}/b7/chat-timeouts/lift`, { userId: t.userId });
                        toast(lt('Timeout lifted'), { tone: 'success' });
                        loadTimeouts();
                      },
                    }),
                },
              ],
              { emptyText: lt('No one is in a chat timeout.') },
            ),
          ),
      );
    loadSlow();
    loadTimeouts();
    const t = setInterval(loadTimeouts, 20000);
    return {
      el: h(
        'div',
        { class: 'stack' },
        card(lt('Slow mode'), slow),
        card(
          lt('Students in a chat timeout'),
          h(
            'div',
            { class: 'stack' },
            h(
              'p',
              { class: 'muted' },
              lt('Students are muted for a while after repeated warnings. You can lift it early.'),
            ),
            timeouts,
          ),
        ),
      ),
      stop: () => clearInterval(t),
    };
  }

  // ------------------------------------------------------------ Poll queue
  function pollScreen() {
    const q = h('input', { class: 'input', type: 'text', maxlength: '300', 'aria-label': lt('Question') });
    const opts = h('textarea', { class: 'input', rows: '4', 'aria-label': lt('Answers, one per line') });
    const dur = num(lt('Open for (seconds)'), { value: 60, min: 10, max: 3600, step: 10 });
    const list = h('div');
    let rows = [];
    const paint = () => {
      clear(list);
      if (!rows.length)
        return list.append(
          h(
            'p',
            { class: 'muted' },
            lt('No polls are waiting. Prepare them before class so you can launch each with one tap.'),
          ),
        );
      list.append(
        h(
          'ol',
          { class: 'rows' },
          rows.map((p, i) =>
            h(
              'li',
              { class: 'row' },
              h(
                'div',
                { class: 'grow' },
                h('strong', {}, p.question),
                h(
                  'div',
                  { class: 'muted' },
                  lt('{a} answers · {b} seconds', { a: p.options, b: p.durationSec }),
                ),
              ),
              p.state === 'launched'
                ? chip(lt('Launched'), 'covered', 'check')
                : [
                    button('↑', {
                      small: true,
                      ariaLabel: lt('Move up'),
                      disabled: i === 0,
                      onclick: () => move(i, -1),
                    }),
                    button('↓', {
                      small: true,
                      ariaLabel: lt('Move down'),
                      disabled: i === rows.length - 1,
                      onclick: () => move(i, 1),
                    }),
                    actionButton(
                      lt('Launch now'),
                      async () => {
                        await c.api.post(`${S}/b11/poll-queue/${p.id}/launch`, {});
                        toast(lt('Poll launched'), { tone: 'success' });
                        load();
                      },
                      { small: true, kind: 'primary' },
                    ),
                  ],
            ),
          ),
        ),
      );
    };
    const move = async (i, d) => {
      const next = [...rows];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      await c.api.put(`${S}/b11/poll-queue/order`, { ids: next.map(x => x.id) });
      load();
    };
    const load = () =>
      run(
        list,
        () => c.api.get(`${S}/b11/poll-queue`),
        r => {
          rows = r.result?.rows || [];
          paint();
        },
      );
    const add = async () => {
      const options = opts.value
        .split('\n')
        .map(x => x.trim())
        .filter(Boolean);
      try {
        await c.api.post(`${S}/b11/poll-queue`, {
          question: q.value.trim(),
          options,
          durationSec: dur.value() || 60,
        });
        q.value = '';
        opts.value = '';
        toast(lt('Added to the queue'), { tone: 'success' });
        load();
      } catch (e) {
        toast((e.body?.errors || [e.plain || e.message]).join('. '), { tone: 'error' });
      }
    };
    load();
    return h(
      'div',
      { class: 'stack' },
      card(
        lt('Prepare a poll'),
        h(
          'div',
          { class: 'stack' },
          h(
            'label',
            { class: 'field' },
            h('span', { class: 'field-label' }, lt('Question (5 to 300 letters)')),
            q,
          ),
          h(
            'label',
            { class: 'field' },
            h('span', { class: 'field-label' }, lt('Answers, one per line (2 to 8, all different)')),
            opts,
          ),
          dur.el,
          actionButton(lt('Add to queue'), add, { kind: 'primary', icon: 'plus' }),
        ),
      ),
      card(lt('Waiting polls'), list),
    );
  }

  // ------------------------------------------------------------ Breakout rooms
  function breakoutScreen() {
    const n = num(lt('Number of rooms'), { value: 4, min: 2, max: 20 });
    const out = h('div', { class: 'stack' });
    const preview = () =>
      run(
        out,
        () => c.api.get(`${S}/b8/breakout-groups?groups=${n.value() || 4}`),
        r =>
          out.append(
            h('p', {}, r.summary),
            h('p', { class: 'muted' }, lt('Rooms avoid putting together students who were paired before.')),
            grid(r.rows || [], [
              { label: lt('Room'), get: x => x.room },
              { label: lt('Students'), get: x => x.members },
            ]),
          ),
      );
    const create = async () => {
      if (
        !(await confirmDialog({
          title: lt('Create these rooms?'),
          text: lt('Students are moved into their rooms straight away.'),
          confirmLabel: lt('Create rooms'),
        }))
      )
        return;
      const r = await c.api.post(`${S}/b8/breakout-groups`, { groups: n.value() || 4 });
      toast(lt('{a} rooms created', { a: r.result?.rooms ?? '' }), { tone: 'success' });
      balance();
    };
    const bal = h('div');
    const balance = () =>
      run(
        bal,
        () => c.api.get(`${S}/b4/breakout-balance`).catch(() => null),
        r =>
          bal.append(
            r
              ? grid(r.rooms || [], [
                  { label: lt('Room'), get: x => x.room },
                  { label: lt('Students'), get: x => x.size },
                  { label: lt('Attendance'), get: x => (x.attPct == null ? '—' : x.attPct + '%') },
                  { label: lt('Quiz average'), get: x => (x.quizPct == null ? '—' : x.quizPct + '%') },
                ])
              : h('p', { class: 'muted' }, lt('No rooms are open yet.')),
          ),
      );
    balance();
    return h(
      'div',
      { class: 'stack' },
      card(
        lt('Fair breakout rooms'),
        h(
          'div',
          { class: 'stack' },
          h(
            'div',
            { class: 'row' },
            n.el,
            actionButton(lt('Preview'), preview),
            actionButton(lt('Create rooms'), create, { kind: 'primary', icon: 'users' }),
          ),
          out,
        ),
      ),
      card(lt('Rooms now'), bal),
    );
  }

  return [
    { value: 'exam', label: lt('Exam mode'), build: examScreen },
    { value: 'announce', label: lt('Announcements'), build: announceScreen },
    { value: 'chat', label: lt('Chat control'), build: chatScreen },
    { value: 'polls', label: lt('Poll queue'), build: pollScreen },
    { value: 'rooms', label: lt('Breakout rooms'), build: breakoutScreen },
  ];
}
