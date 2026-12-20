// Planner: the learner's classes as a week grid, a month, or an agenda; clash warnings; reminders; and a
// calendar file for everything on screen. Classes come from the student dashboard (upcoming and past).
import { h, mount, download } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { pageHead, card } from '../../ui/misc.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { segmented, selectField, checkField } from '../../ui/field.js';
import { button } from '../../ui/button.js';
import { statusChip } from '../../ui/chip.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { ZONE } from '../../learn/common.js';
import { learnPrefs, setLearnerPrefs } from '../../learn/prefs-sync.js';
import {
  askNotificationPermission,
  notificationState,
  refreshReminders,
} from '../../learn/reminder-runtime.js';
import {
  weekDays,
  monthGrid,
  shiftMonth,
  groupByDay,
  findClashes,
  layoutDay,
  visibleHours,
  loadSummary,
  toIcs,
  isActive,
} from '../../learn/lib/planner.js';
import {
  addDays,
  weekStart,
  fmtClock,
  fmtDayLabel,
  fmtMonthLabel,
  dayKey,
  countdownText,
} from '../../learn/lib/time.js';

const eventLink = (s, clashes, extra = {}) => {
  const clash = clashes.has(s.id);
  return h(
    'a',
    {
      href: s.status === 'live' ? `#/class/${s.id}` : `#/classes/${s.id}`,
      class: ['pl-event', 'status-' + s.status, clash && 'has-clash', extra.className],
      style: extra.style,
      title: `${s.title} · ${fmtClock(s.plannedStart, ZONE)}–${fmtClock(s.plannedEnd, ZONE)}${clash ? ' · ' + lt('Clashes with another class') : ''}`,
    },
    h('span', { class: 'pl-time' }, fmtClock(s.plannedStart, ZONE)),
    h('span', { class: 'pl-title' }, s.title),
    clash
      ? h(
          'span',
          { class: 'pl-flag' },
          icon('alert', { size: 14 }),
          h('span', { class: 'sr-only' }, lt('Clashes with another class')),
        )
      : null,
    s.status === 'live' ? h('span', { class: 'pl-live' }, lt('Live')) : null,
  );
};

function weekView(sessions, anchor, now, clashes) {
  const days = weekDays(anchor, ZONE);
  const inWeek = sessions.filter(s => days.some(d => d.key === dayKey(s.plannedStart, ZONE)));
  const { startHour, endHour } = visibleHours(inWeek, ZONE);
  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const byDay = groupByDay(inWeek, ZONE);
  const gutter = h(
    'div',
    { class: 'pl-gutter', 'aria-hidden': 'true' },
    hours.map(hr => h('div', { class: 'pl-hour' }, `${String(hr).padStart(2, '0')}:00`)),
  );
  const cols = days.map(d => {
    const body = h(
      'div',
      { class: 'pl-col-body', style: { height: hours.length * 56 + 'px' } },
      hours.map(() => h('div', { class: 'pl-line' })),
    );
    for (const slot of layoutDay(byDay.get(d.key) || [], { startHour, endHour, zone: ZONE })) {
      body.append(
        eventLink(slot.session, clashes, {
          style: {
            top: slot.top + '%',
            height: slot.height + '%',
            left: (slot.col / slot.cols) * 100 + '%',
            width: 100 / slot.cols + '%',
          },
        }),
      );
    }
    const today = d.key === dayKey(now, ZONE);
    return h(
      'div',
      { class: ['pl-col', today && 'is-today'] },
      h('div', { class: 'pl-col-head' }, fmtDayLabel(d.ts, ZONE)),
      body,
    );
  });
  return h('div', { class: 'pl-week', role: 'group', 'aria-label': lt('Week view') }, gutter, ...cols);
}

function monthView(sessions, anchor, now, clashes, openDay) {
  const weeks = monthGrid(anchor, ZONE, now);
  const byDay = groupByDay(sessions, ZONE);
  const head = h(
    'div',
    { class: 'pl-month-head', 'aria-hidden': 'true' },
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => h('span', {}, d)),
  );
  const cells = weeks.flat().map(c => {
    const list = (byDay.get(c.key) || []).filter(isActive);
    return h(
      'div',
      { class: ['pl-cell', !c.inMonth && 'is-out', c.isToday && 'is-today'] },
      h(
        'button',
        {
          type: 'button',
          class: 'pl-daynum',
          onclick: () => openDay(c.ts),
          'aria-label': `${fmtDayLabel(c.ts, ZONE)}${list.length ? ', ' + lt('{n} classes', { n: list.length }) : ''}`,
        },
        c.day,
      ),
      list.slice(0, 2).map(s => eventLink(s, clashes, { className: 'pl-chip' })),
      list.length > 2
        ? h(
            'button',
            { type: 'button', class: 'pl-more', onclick: () => openDay(c.ts) },
            lt('+{n} more', { n: list.length - 2 }),
          )
        : null,
    );
  });
  return h(
    'div',
    { class: 'pl-month', role: 'group', 'aria-label': lt('Month view') },
    head,
    h('div', { class: 'pl-month-grid' }, cells),
  );
}

function agendaView(sessions, now, clashes) {
  const upcoming = sessions
    .filter(s => isActive(s) && s.plannedEnd > now - 3600000)
    .sort((a, b) => a.plannedStart - b.plannedStart);
  if (!upcoming.length)
    return empty({
      icon: 'calendar',
      title: lt('Nothing coming up'),
      text: lt('When a trainer schedules a class for your cohort it appears here.'),
    });
  const groups = groupByDay(upcoming, ZONE);
  return h(
    'div',
    { class: 'pl-agenda' },
    [...groups.entries()].map(([key, list]) =>
      h(
        'section',
        { class: 'pl-day' },
        h(
          'h3',
          {},
          fmtDayLabel(list[0].plannedStart, ZONE),
          key === dayKey(now, ZONE) ? h('span', { class: 'chip chip-info' }, lt('Today')) : null,
        ),
        h(
          'ul',
          { class: 'rows' },
          list.map(s =>
            h(
              'li',
              {},
              h('span', { class: 'icon-bubble' }, icon(s.status === 'live' ? 'video' : 'calendar')),
              h(
                'div',
                { class: 'grow' },
                h('div', { class: 'title' }, s.title),
                h(
                  'div',
                  { class: 'sub' },
                  `${fmtClock(s.plannedStart, ZONE)}–${fmtClock(s.plannedEnd, ZONE)} · ${s.cohortId} · ${countdownText(s.plannedStart - now)}`,
                ),
                clashes.has(s.id)
                  ? h(
                      'div',
                      { class: 'sub problem-text' },
                      icon('alert', { size: 14 }),
                      ' ',
                      lt('Clashes with another class'),
                    )
                  : null,
              ),
              statusChip(s.status),
              h('a', { class: 'btn btn-tertiary btn-small', href: `#/classes/${s.id}` }, lt('Details')),
            ),
          ),
        ),
      ),
    ),
  );
}

function reminderCard(onChange) {
  const p = learnPrefs.get();
  const state = notificationState();
  const on = checkField(lt('Remind me before each class'), {
    checked: p.reminders,
    onchange: v => {
      setLearnerPrefs({ reminders: v });
      onChange();
    },
  });
  const lead = selectField(
    lt('How long before'),
    [5, 10, 15, 30, 60, 120].map(m => ({
      value: m,
      label: m >= 60 ? lt('{n} h', { n: m / 60 }) : lt('{n} min', { n: m }),
    })),
    {
      value: p.reminderLead,
      onchange: v => {
        setLearnerPrefs({ reminderLead: +v });
        onChange();
      },
    },
  );
  const perm = h('div', { class: 'stack-sm' });
  const paintPerm = () => {
    const st = notificationState();
    mount(
      perm,
      st === 'granted'
        ? h(
            'p',
            { class: 'small covered-text' },
            icon('check', { size: 15 }),
            ' ',
            lt('Notifications are allowed on this device.'),
          )
        : st === 'denied'
          ? banner(
              'waiting',
              lt('Notifications are blocked'),
              lt(
                'You will see reminders inside the app while it is open. To get them outside the app, allow notifications for this site in your browser settings.',
              ),
            )
          : st === 'unsupported'
            ? h(
                'p',
                { class: 'small muted' },
                lt(
                  'This browser cannot show notifications. Reminders appear inside the app while it is open.',
                ),
              )
            : button(lt('Allow notifications'), {
                icon: 'bell',
                onclick: async () => {
                  await askNotificationPermission();
                  paintPerm();
                  refreshReminders();
                },
              }),
    );
  };
  paintPerm();
  void state;
  return card(
    lt('Reminders'),
    h(
      'div',
      { class: 'stack' },
      on.el,
      lead.el,
      perm,
      h(
        'p',
        { class: 'hint' },
        lt(
          'Reminders run while the app is open in a tab. For reminders when it is closed, add the classes to your phone calendar below.',
        ),
      ),
    ),
  );
}

export default async function plannerView({ root, scope }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({
      title: lt('Planner'),
      lede: lt('Your classes by week or month, with reminders and clash warnings.'),
    }),
    body,
  );
  let sessions = [];
  let anchor = Date.now();
  let view = learnPrefs.get().plannerView || 'week';
  const stage = h('div', { class: 'pl-stage' });
  const summary = h('p', { class: 'small muted', 'aria-live': 'polite' });
  const label = h('h2', { class: 'pl-label' });

  const paint = () => {
    const now = Date.now();
    const clashes = findClashes(sessions);
    if (view === 'week') {
      const days = weekDays(anchor, ZONE);
      label.textContent = `${fmtDayLabel(days[0].ts, ZONE)} – ${fmtDayLabel(days[6].ts, ZONE)}`;
      mount(stage, weekView(sessions, anchor, now, clashes));
    } else if (view === 'month') {
      label.textContent = fmtMonthLabel(anchor, ZONE);
      mount(
        stage,
        monthView(sessions, anchor, now, clashes, ts => {
          anchor = ts;
          view = 'week';
          seg.set('week');
          paint();
        }),
      );
    } else {
      label.textContent = lt('Coming up');
      mount(stage, agendaView(sessions, now, clashes));
    }
    const inView =
      view === 'agenda'
        ? sessions.filter(s => s.plannedEnd > now)
        : sessions.filter(
            s =>
              s.plannedStart >=
                (view === 'week' ? weekStart(anchor, ZONE) : shiftMonth(anchor, 0, ZONE) - 7 * 86400000) &&
              s.plannedStart <
                (view === 'week'
                  ? addDays(weekStart(anchor, ZONE), 7, ZONE)
                  : shiftMonth(anchor, 1, ZONE) + 7 * 86400000),
          );
    const sum = loadSummary(inView);
    summary.textContent = lt('{c} classes, {h} hours{x}', {
      c: sum.classes,
      h: sum.hours,
      x: sum.clashes ? ` · ${lt('{n} clash', { n: sum.clashes })}` : '',
    });
  };
  const step = dir => {
    anchor = view === 'month' ? shiftMonth(anchor, dir, ZONE) : addDays(anchor, 7 * dir, ZONE);
    paint();
  };
  const seg = segmented(
    [
      { value: 'week', label: lt('Week') },
      { value: 'month', label: lt('Month') },
      { value: 'agenda', label: lt('Agenda') },
    ],
    {
      value: view,
      label: lt('Planner view'),
      onchange: v => {
        view = v;
        setLearnerPrefs({ plannerView: v });
        paint();
      },
    },
  );

  try {
    const dash = await api.get('/api/v1/dashboard/student');
    sessions = [...dash.past.slice(-30), ...dash.upcoming];
  } catch (e) {
    return mount(
      body,
      errorBox(e, () => location.reload()),
    );
  }
  const clashAll = findClashes(sessions.filter(s => s.plannedEnd > Date.now()));
  const exportIcs = () => {
    const list = sessions.filter(s => s.plannedEnd > Date.now() && isActive(s));
    if (!list.length) return toast(lt('There are no upcoming classes to add.'));
    download('measur-live-classes.ics', toIcs(list, { origin: location.origin }), 'text/calendar');
    toast(
      lt('Calendar file downloaded. Open it to add {n} classes to your phone or computer calendar.', {
        n: list.length,
      }),
      { tone: 'success' },
    );
  };
  mount(
    body,
    clashAll.size
      ? banner(
          'waiting',
          lt('Some upcoming classes overlap'),
          lt('They are marked with a warning. Talk to your trainer if you cannot attend both.'),
        )
      : null,
    h(
      'div',
      { class: 'pl-toolbar' },
      h(
        'div',
        { class: 'row' },
        button('', {
          kind: 'icon',
          icon: 'chevron-left',
          ariaLabel: lt('Previous'),
          onclick: () => step(-1),
        }),
        button(lt('Today'), {
          small: true,
          onclick: () => {
            anchor = Date.now();
            paint();
          },
        }),
        button('', { kind: 'icon', icon: 'chevron-right', ariaLabel: lt('Next'), onclick: () => step(1) }),
      ),
      label,
      seg.el,
    ),
    summary,
    stage,
    h(
      'div',
      { class: 'grid-2' },
      reminderCard(() => {}),
      card(
        lt('Take it with you'),
        h(
          'div',
          { class: 'stack-sm' },
          h(
            'p',
            {},
            lt(
              'Download your upcoming classes as a calendar file. Each one comes with an alert before it starts.',
            ),
          ),
          button(lt('Add all to my calendar'), { icon: 'download', onclick: exportIcs }),
        ),
      ),
    ),
  );
  paint();
  scope.add(() => void 0);
}
