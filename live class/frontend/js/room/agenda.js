import { t } from '../core/i18n.js';
// Plan tab: agenda with start/done per item, a shared countdown timer, learning outcomes to tick off,
// shared and private notes (with conflict handling), breakout rooms and pairs, and overrun extension.
import { h, mount, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtDuration } from '../core/format.js';
import { button, actionButton } from '../ui/button.js';
import { chip } from '../ui/chip.js';
import { textField, selectField } from '../ui/field.js';
import { formDialog, openDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { card } from '../ui/misc.js';
import { empty } from '../ui/empty.js';

import { lt } from '../learn/i18n.js';
export default function agenda(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const agendaBox = h('div'),
    timerBox = h('div'),
    outBox = h('div'),
    notesBox = h('div'),
    breakBox = h('div');
  let ag = { items: [], currentId: null },
    outcomes = [],
    timer = { endsAt: null, label: '', now: Date.now() },
    offset = 0,
    breakouts = { rooms: [] };
  let sharedNote = { text: '', version: 0 };

  // ---------- agenda
  function drawAgenda() {
    mount(
      agendaBox,
      card(
        lt('Agenda'),
        ag.items.length
          ? h(
              'ol',
              { class: 'rows' },
              ag.items.map(it =>
                h(
                  'li',
                  {},
                  h(
                    'div',
                    { class: 'grow' },
                    h('div', { class: 'title' }, it.title),
                    h('div', { class: 'sub' }, lt('{a} min', { a: it.minutes })),
                  ),
                  it.done
                    ? chip(lt('Done'), 'covered', 'check')
                    : ag.currentId === it.id
                      ? chip(lt('Now'), 'info', 'play')
                      : null,
                  c.isStaff && !it.done
                    ? actionButton(
                        ag.currentId === it.id ? 'Mark done' : 'Start',
                        async () => {
                          await c.api.post(
                            `${S}/agenda/${it.id}/${ag.currentId === it.id ? 'done' : 'start'}`,
                          );
                        },
                        { small: true, kind: ag.currentId === it.id ? 'secondary' : 'primary' },
                      )
                    : null,
                ),
              ),
            )
          : empty({
              icon: 'list',
              title: lt('No agenda yet'),
              text: c.isStaff
                ? lt('Add the parts of the class so everyone can follow.')
                : lt('The trainer has not added an agenda.'),
            }),
        {
          actions: c.isStaff
            ? button(lt('Edit agenda'), { small: true, icon: 'pencil', onclick: editAgenda })
            : null,
        },
      ),
    );
  }
  async function editAgenda() {
    const v = await formDialog({
      title: lt('Edit agenda'),
      text: lt('One part per line, like: Safety briefing | 10'),
      submitLabel: 'Save agenda',
      fields: [
        {
          name: 'text',
          label: lt('Parts (title | minutes)'),
          multiline: true,
          rows: 8,
          value: ag.items.map(i => `${i.title} | ${i.minutes}`).join('\n'),
        },
      ],
    });
    if (!v) return;
    const items = v.text
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .map(l => {
        const [t, m] = l.split('|');
        return { title: t.trim(), minutes: Number(m) || 5, done: false };
      });
    try {
      await c.api.put(`${S}/agenda`, { items });
      toast(lt('Agenda saved.'), { tone: 'success' });
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }

  // ---------- timer
  const clock = h('div', { class: 'timer-display', role: 'timer', 'aria-label': lt('Class timer') }, '0:00');
  function tick() {
    const left = timer.endsAt ? Math.max(0, timer.endsAt - (Date.now() + offset)) : 0;
    clock.textContent = timer.endsAt ? fmtDuration(left) : '—';
    clock.classList.toggle('is-low', timer.endsAt && left < 30000);
  }
  function drawTimer() {
    mount(
      timerBox,
      card(
        lt('Timer'),
        h(
          'div',
          { class: 'stack' },
          h('div', { class: 'row' }, clock, h('span', { class: 'muted' }, timer.label || '')),
          c.isStaff
            ? h(
                'div',
                { class: 'row' },
                [2, 5, 10, 15].map(m =>
                  button(lt('{a} min', { a: m }), {
                    small: true,
                    onclick: () =>
                      c.api
                        .post(`${S}/timer/start`, { minutes: m, label: lt('Activity') })
                        .catch(e => toast(e.plain, { tone: 'error' })),
                  }),
                ),
                button(lt('Stop'), {
                  small: true,
                  kind: 'danger-outline',
                  onclick: () => c.api.post(`${S}/timer/stop`),
                }),
              )
            : null,
          c.isStaff
            ? button(lt('Extend the class'), {
                small: true,
                icon: 'clock',
                onclick: async () => {
                  const v = await formDialog({
                    title: lt('Extend the class'),
                    text: lt('Everyone is told the class will run longer.'),
                    fields: [
                      {
                        name: 'minutes',
                        label: lt('Extra minutes (1 to 120)'),
                        type: 'number',
                        value: 10,
                        required: true,
                        min: 1,
                        max: 120,
                      },
                    ],
                    submitLabel: 'Extend',
                  });
                  if (v)
                    c.api
                      .post(`${S}/overrun/extend`, { minutes: v.minutes })
                      .then(() => toast(lt('Class extended.'), { tone: 'success' }))
                      .catch(e => toast(e.plain, { tone: 'error' }));
                },
              })
            : null,
        ),
      ),
    );
    tick();
  }

  // ---------- outcomes
  function drawOutcomes() {
    mount(
      outBox,
      card(
        lt('Learning outcomes'),
        outcomes.length
          ? h(
              'ul',
              { class: 'check-list' },
              outcomes.map(o =>
                h(
                  'li',
                  {},
                  c.isStaff
                    ? h('input', {
                        type: 'checkbox',
                        checked: o.done,
                        'aria-label': o.text,
                        style: { width: '22px', height: '22px', accentColor: 'var(--green)' },
                        onchange: e =>
                          c.api.post(`${S}/outcomes/${o.index}/toggle`).catch(x => {
                            toast(x.plain, { tone: 'error' });
                            e.target.checked = o.done;
                          }),
                      })
                    : icon(o.done ? 'check-circle' : 'clock', { size: 20 }),
                  h('span', {}, o.text),
                  o.done && !c.isStaff ? chip(lt('Covered'), 'covered', 'check') : null,
                ),
              ),
            )
          : h('p', { class: 'muted' }, lt('No outcomes were set for this class.')),
      ),
    );
  }

  // ---------- notes
  function drawNotes() {
    const shared = h(
      'textarea',
      {
        class: 'textarea',
        rows: 5,
        'aria-label': lt('Shared notes'),
        value: sharedNote.text,
        readonly: !c.isStaff,
        placeholder: c.isStaff ? lt('Notes everyone can read') : lt('The trainer has not shared notes.'),
      },
      sharedNote.text,
    );
    const priv = h('textarea', {
      class: 'textarea',
      rows: 5,
      'aria-label': lt('My private notes'),
      placeholder: lt('Only you can see these notes'),
    });
    if (c.isStaff)
      c.api
        .get(`${S}/notes/private`)
        .then(r => {
          priv.value = r.text || '';
        })
        .catch(() => {});
    const savePriv = debounce(
      () => c.api.put(`${S}/notes/private`, { text: priv.value }).catch(() => {}),
      900,
    );
    priv.addEventListener('input', savePriv);
    const status = h('span', { class: 'small muted', role: 'status' });
    if (c.isStaff)
      shared.addEventListener(
        'input',
        debounce(async () => {
          try {
            const r = await c.api.put(`${S}/notes/shared`, {
              text: shared.value,
              version: sharedNote.version,
            });
            sharedNote = { text: shared.value, version: r.version ?? sharedNote.version + 1 };
            status.textContent = lt('Saved');
          } catch (e) {
            status.textContent =
              e.message === 'version_conflict'
                ? lt('Someone else changed these notes. Reload to see their version.')
                : e.plain;
          }
        }, 900),
      );
    mount(
      notesBox,
      card(
        lt('Notes'),
        h(
          'div',
          { class: 'stack' },
          h('div', { class: 'field' }, h('label', {}, lt('Shared notes')), shared, status),
          c.isStaff
            ? h(
                'div',
                { class: 'field' },
                h('label', {}, lt('My private notes')),
                priv,
                h('div', { class: 'hint' }, lt('Saved automatically.')),
              )
            : null,
        ),
      ),
    );
  }

  // ---------- breakouts
  async function drawBreakouts() {
    if (!c.isStaff) {
      mount(
        breakBox,
        breakouts.rooms.length
          ? card(
              lt('Your breakout room'),
              h(
                'ul',
                { class: 'rows' },
                breakouts.rooms
                  .filter(r => r.userIds?.includes(c.me.id))
                  .map(r =>
                    h(
                      'li',
                      {},
                      h(
                        'div',
                        { class: 'grow' },
                        h('div', { class: 'title' }, r.name),
                        h(
                          'div',
                          { class: 'sub' },
                          lt('Talk with your group. The trainer will call you back.'),
                        ),
                      ),
                    ),
                  ),
              ),
            )
          : null,
      );
      return;
    }
    mount(
      breakBox,
      card(
        lt('Breakout groups'),
        h(
          'div',
          { class: 'stack' },
          breakouts.rooms.length
            ? h(
                'ul',
                { class: 'rows' },
                breakouts.rooms.map(r =>
                  h(
                    'li',
                    {},
                    h(
                      'div',
                      { class: 'grow' },
                      h('div', { class: 'title' }, r.name),
                      h('div', { class: 'sub' }, lt('{a} people', { a: r.userIds?.length || 0 })),
                    ),
                  ),
                ),
              )
            : h('p', { class: 'muted' }, lt('No groups yet.')),
          h(
            'div',
            { class: 'row' },
            button(lt('Make groups'), { icon: 'users', onclick: makeGroups }),
            button(lt('Make pairs'), { icon: 'users', onclick: makePairs }),
            breakouts.rooms.length
              ? actionButton(
                  'Bring everyone back',
                  async () => {
                    await c.api.post(`${S}/breakouts/return`, {});
                    toast(lt('Everyone is back in the main room.'), { tone: 'success' });
                  },
                  { kind: 'primary' },
                )
              : null,
          ),
        ),
      ),
    );
  }
  async function makeGroups() {
    const v = await formDialog({
      title: lt('Make groups'),
      fields: [
        {
          name: 'groups',
          label: lt('How many groups (2 to 10)'),
          type: 'number',
          value: 3,
          required: true,
          min: 2,
          max: 10,
        },
      ],
      submitLabel: 'Create groups',
    });
    if (!v) return;
    try {
      const r = await c.api.post(`${S}/groups/propose`, { groups: v.groups, mode: 'balanced', apply: true });
      toast(lt('{a} groups created.', { a: r.groups?.length ?? v.groups }), { tone: 'success' });
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }
  async function makePairs() {
    try {
      await c.api.post(`${S}/pairs`, { apply: true });
      toast(lt('Pairs created.'), { tone: 'success' });
    } catch (e) {
      toast(e.plain, { tone: 'error' });
    }
  }

  async function load() {
    const [a, o, t, n, b] = await Promise.all([
      c.api.get(`${S}/agenda`),
      c.api.get(`${S}/outcomes`),
      c.api.get(`${S}/timer`),
      c.api.get(`${S}/notes/shared`).catch(() => ({ text: '', version: 0 })),
      c.api.get(`${S}/breakouts`).catch(() => ({ rooms: [] })),
    ]);
    ag = a;
    outcomes = o.outcomes;
    timer = t;
    offset = t.now - Date.now();
    sharedNote = { text: n.text || '', version: n.version || 0 };
    breakouts = b;
    drawAgenda();
    drawTimer();
    drawOutcomes();
    drawNotes();
    drawBreakouts();
  }
  c.on('agenda.state', d => {
    ag = d;
    drawAgenda();
  });
  c.on('timer.state', d => {
    timer = d;
    offset = (d.now || Date.now()) - Date.now();
    drawTimer();
    if (!d.endsAt && timer.label) toast(lt('Timer finished.'));
  });
  c.on('outcomes.state', async () => {
    outcomes = (await c.api.get(`${S}/outcomes`)).outcomes;
    drawOutcomes();
  });
  c.on('notes.shared', async () => {
    const n = await c.api.get(`${S}/notes/shared`).catch(() => null);
    if (n && !c.isStaff) {
      sharedNote = { text: n.text || '', version: n.version || 0 };
      drawNotes();
    }
  });
  c.on('breakout.state', load);
  c.on('breakout.assigned', d => {
    if (d.userIds?.includes(c.me.id) || d.userId === c.me.id)
      toast('You are in a breakout room: ' + (d.name || ''), { ms: 8000 });
    load();
  });
  c.on('breakout.returned', load);
  let iv = null;
  return {
    id: 'plan',
    title: t('room.tab.plan'),
    el: h('div', { class: 'stack' }, timerBox, agendaBox, outBox, breakBox, notesBox),
    start() {
      load();
      iv = setInterval(tick, 500);
    },
    shown: load,
    stop() {
      clearInterval(iv);
    },
  };
}
