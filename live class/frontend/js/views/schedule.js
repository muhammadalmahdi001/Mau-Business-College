// Schedule: a week view and a list view of the classes this person can see, with filters.
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { api } from '../core/api.js';
import {
  startOfWeek,
  dayKey,
  fmtTime,
  fmtShortDate,
  fmtDateTime,
  DAY,
  isToday,
  fmtRange,
  fmtWeekday,
} from '../core/format.js';
import { pageHead, card } from '../ui/misc.js';
import { segmented, selectField } from '../ui/field.js';
import { button, linkButton } from '../ui/button.js';
import { statusChip } from '../ui/chip.js';
import { dataTable } from '../ui/table.js';
import { loading, errorBox, empty } from '../ui/empty.js';
import { poller } from '../core/poll.js';

import { lt } from '../learn/i18n.js';
export default async function schedule({ root, me, scope, query }) {
  const staff = me.role === 'trainer' || me.role === 'admin';
  let weekStart = startOfWeek(Date.now());
  let mode = query.view === 'list' ? 'list' : 'week';
  let statusFilter = 'all';
  let rows = [];
  const out = h('div', {}, loading());

  const view = segmented(
    [
      { value: 'week', label: lt('Week') },
      { value: 'list', label: lt('List') },
    ],
    {
      value: mode,
      label: lt('View'),
      onchange: v => {
        mode = v;
        draw();
      },
    },
  );
  const filter = selectField(
    lt('Show'),
    [
      { value: 'all', label: lt('All classes') },
      { value: 'live', label: lt('Live now') },
      { value: 'scheduled', label: lt('Scheduled') },
      { value: 'ended', label: lt('Past') },
      { value: 'cancelled', label: lt('Cancelled') },
    ],
    {
      value: 'all',
      onchange: v => {
        statusFilter = v;
        draw();
      },
    },
  );
  filter.el.style.margin = '0';
  const label = h('strong', { 'aria-live': 'polite' });
  const prev = button(lt('Earlier week'), {
    kind: 'icon',
    icon: 'chevron-left',
    onclick: () => {
      weekStart -= 7 * DAY;
      draw();
    },
  });
  const nextB = button(lt('Later week'), {
    kind: 'icon',
    icon: 'chevron-right',
    onclick: () => {
      weekStart += 7 * DAY;
      draw();
    },
  });
  const today = button(lt('This week'), {
    kind: 'secondary',
    small: true,
    onclick: () => {
      weekStart = startOfWeek(Date.now());
      draw();
    },
  });
  const weekNav = h('div', { class: 'row' }, prev, label, nextB, today);

  root.append(
    pageHead({
      title: lt('Schedule'),
      lede: staff
        ? lt('Every class you teach or can see, by week.')
        : lt('Your classes, by week. Open a class to see how to join.'),
      actions: staff
        ? linkButton(lt('Create a class'), '#/class/new', { kind: 'primary', icon: 'plus' })
        : null,
    }),
    h('div', { class: 'toolbar' }, view.el, filter.el, h('span', { class: 'spacer' }), weekNav),
    out,
  );

  async function load() {
    const [dash, hist] = await Promise.all([
      api.get(`/api/v1/dashboard/${staff ? 'trainer' : 'student'}`),
      api.get('/api/v1/dashboard/upcoming'),
    ]);
    const map = new Map();
    for (const s of [...(dash.upcoming || []), ...(dash.past || []), ...(hist.sessions || [])])
      map.set(s.id, s);
    rows = [...map.values()].sort((a, b) => a.plannedStart - b.plannedStart);
    draw();
  }

  function visible() {
    return rows.filter(s => statusFilter === 'all' || s.status === statusFilter);
  }

  function eventLink(s) {
    const cls = ['event', s.status === 'live' && 'is-live', s.status === 'cancelled' && 'is-cancelled'];
    return h(
      'a',
      { class: cls, href: `#/classes/${s.id}` },
      h('span', { class: 'when' }, fmtTime(s.plannedStart)),
      s.title,
      h('div', { class: 'small' }, s.status === 'live' ? lt('Live now') : s.cohortId),
    );
  }

  function draw() {
    label.textContent = `${fmtShortDate(weekStart)} – ${fmtShortDate(weekStart + 6 * DAY)}`;
    weekNav.hidden = mode !== 'week';
    const list = visible();
    if (mode === 'list') {
      mount(
        out,
        dataTable({
          caption: lt('Classes'),
          emptyTitle: lt('No classes match'),
          emptyText: lt('Change the filter or create a class.'),
          rows: list,
          initialSort: { key: 'plannedStart', dir: 'asc' },
          columns: [
            { key: 'title', label: lt('Class'), render: s => h('a', { href: `#/classes/${s.id}` }, s.title) },
            {
              key: 'plannedStart',
              label: lt('When'),
              render: s => `${fmtWeekday(s.plannedStart).slice(0, 3)} ${fmtDateTime(s.plannedStart)}`,
            },
            { key: 'durationMin', label: lt('Length'), num: true, render: s => s.durationMin + ' min' },
            { key: 'cohortId', label: lt('Cohort') },
            { key: 'status', label: lt('Status'), render: s => statusChip(s.status) },
            {
              key: 'official',
              label: lt('Timetable'),
              render: s =>
                s.official ? statusChip('approved', 'Confirmed') : statusChip('pending', 'Not confirmed'),
            },
          ],
        }).el,
      );
      return;
    }
    const days = Array.from({ length: 7 }, (_, i) => weekStart + i * DAY);
    const grid = h(
      'div',
      { class: 'week' },
      days.map(d => {
        const key = dayKey(d);
        const evs = list.filter(s => dayKey(s.plannedStart) === key);
        return h(
          'section',
          {
            class: ['week-day', isToday(d) && 'is-today'],
            'aria-label': `${fmtWeekday(d)} ${fmtShortDate(d)}`,
          },
          h('h4', {}, `${fmtWeekday(d).slice(0, 3)} ${fmtShortDate(d)}`),
          evs.length ? evs.map(eventLink) : h('span', { class: 'small faint' }, lt('No classes')),
        );
      }),
    );
    mount(out, grid);
    if (!list.some(s => s.plannedStart >= weekStart && s.plannedStart < weekStart + 7 * DAY))
      out.append(
        h(
          'p',
          { class: 'muted', style: { marginTop: '16px' } },
          lt('No classes this week. Use the arrows to look at another week.'),
        ),
      );
  }

  try {
    await load();
  } catch (e) {
    mount(out, errorBox(e, load));
  }
  const p = poller(() => load().catch(() => {}), 30000, { immediate: false });
  scope.add(() => p.stop());
}
