// Revision planner for one exam or CAT: choose the days you can study, how long each day, and which recent class
// topics to cover. The plan spreads new study, a short recall two days later, and review days before the exam.
// It can be printed, downloaded as text or as calendar events. The plan stays on this device.
import { h, mount, download } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { pageHead, card } from '../../ui/misc.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { button } from '../../ui/button.js';
import { selectField, checkField } from '../../ui/field.js';
import { lt } from '../../learn/i18n.js';
import { ZONE, backLink, safeStorage } from '../../learn/common.js';
import { fmtDayLabel } from '../../learn/lib/time.js';
import { countdownParts } from '../../learn/lib/key-dates.js';
import {
  availableDays,
  buildPlan,
  planToText,
  planToIcs,
  summarize,
  KIND_WORD,
} from '../../learn/lib/revision-plan.js';

const DAYS = [
  [1, 'Mon'],
  [2, 'Tue'],
  [3, 'Wed'],
  [4, 'Thu'],
  [5, 'Fri'],
  [6, 'Sat'],
  [0, 'Sun'],
];
const KIND_ICON = { learn: 'book', recall: 'refresh', review: 'layers', rest: 'moon' };
const KIND_LABEL = { learn: 'Study', recall: 'Recall', review: 'Review', rest: 'Rest' };
const key = id => `lc_revision_${id}`;

export default async function revisionView({ root, params }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(body);
  let item;
  let classes;
  try {
    const [d, dash] = await Promise.all([
      api.get('/api/v1/learner/dates'),
      api.get('/api/v1/dashboard/student'),
    ]);
    item = d.dates.find(x => x.id === params.id);
    classes = [
      ...new Map(
        dash.past
          .filter(s => s.status === 'ended')
          .slice(-12)
          .reverse()
          .map(s => [s.title, s]),
      ).values(),
    ];
  } catch (e) {
    return mount(
      body,
      backLink('#/dates', lt('Key dates')),
      errorBox(e, () => location.reload()),
    );
  }
  if (!item)
    return mount(
      body,
      backLink('#/dates', lt('Key dates')),
      empty({
        icon: 'calendar',
        title: lt('That date was not found'),
        text: lt('It may have been deleted.'),
      }),
    );

  const store = safeStorage();
  let saved = {};
  try {
    saved = JSON.parse(store?.getItem(key(item.id)) || '{}');
  } catch {
    saved = {};
  }
  const weekdays = new Set(saved.weekdays || [1, 2, 3, 4, 5, 6]);
  const minutes = selectField(
    lt('Time each study day'),
    [30, 45, 60, 90, 120].map(m => ({ value: m, label: lt('{n} min', { n: m }) })),
    { value: saved.minutes || 60 },
  );
  const picks = new Map(
    classes.map(c => [
      c.id,
      { on: saved.picks ? c.id in saved.picks : true, weight: saved.picks?.[c.id] || 1, title: c.title },
    ]),
  );
  const out = h('div', { class: 'stack' });
  const when = countdownParts(item, Date.now(), ZONE);

  function generate() {
    const topics = [...picks.entries()]
      .filter(([, v]) => v.on)
      .map(([id, v]) => ({ id, title: v.title, weight: v.weight }));
    const days = availableDays({ now: Date.now(), examAt: item.at, weekdays: [...weekdays], zone: ZONE });
    const plan = buildPlan({ topics, days, minutesPerDay: +minutes.input.value, zone: ZONE });
    try {
      store?.setItem(
        key(item.id),
        JSON.stringify({
          weekdays: [...weekdays],
          minutes: +minutes.input.value,
          picks: Object.fromEntries(topics.map(t => [t.id, t.weight])),
        }),
      );
    } catch {
      /* the plan still shows */
    }
    const sum = summarize(plan);
    mount(
      out,
      plan.warnings.map(w => banner('waiting', lt('Check this'), lt(w.text, w.vars))),
      plan.days.length
        ? card(
            lt('Your plan'),
            h(
              'div',
              { class: 'stack' },
              h(
                'p',
                { class: 'small muted' },
                lt('{d} study days, about {m} of study.', {
                  d: sum.days,
                  m: lt('{h} h {n} min', {
                    h: Math.floor(plan.totalMinutes / 60),
                    n: plan.totalMinutes % 60,
                  }),
                }),
              ),
              h(
                'ol',
                { class: 'rv-plan' },
                plan.days.map(d =>
                  h(
                    'li',
                    { class: 'rv-day' },
                    h(
                      'div',
                      { class: 'rv-date' },
                      fmtDayLabel(d.ts, ZONE),
                      h('span', { class: 'small muted' }, d.minutes ? lt('{n} min', { n: d.minutes }) : ''),
                    ),
                    h(
                      'ul',
                      { class: 'rv-tasks' },
                      d.tasks.map(t =>
                        h(
                          'li',
                          { class: 'rv-' + t.kind },
                          h('span', { class: 'icon-bubble' }, icon(KIND_ICON[t.kind], { size: 16 })),
                          h(
                            'span',
                            { class: 'grow' },
                            t.minutes
                              ? h('span', {}, h('strong', {}, lt(KIND_LABEL[t.kind])), ': ', t.title)
                              : lt(t.title),
                          ),
                          t.minutes
                            ? h('span', { class: 'small muted' }, lt('{n} min', { n: t.minutes }))
                            : null,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              h(
                'div',
                { class: 'row wrap no-print' },
                button(lt('Print'), { icon: 'printer', onclick: () => window.print() }),
                button(lt('Download as text'), {
                  icon: 'download',
                  onclick: () =>
                    download(
                      'revision-plan.txt',
                      planToText(plan, item.title, ts => fmtDayLabel(ts, ZONE)),
                      'text/plain',
                    ),
                }),
                button(lt('Add to my calendar'), {
                  icon: 'calendar',
                  onclick: () => download('revision-plan.ics', planToIcs(plan, item.title), 'text/calendar'),
                }),
              ),
            ),
          )
        : null,
    );
  }

  const dayChips = h(
    'div',
    { class: 'pill-list', role: 'group', 'aria-label': lt('Days you can study') },
    DAYS.map(([n, label]) => {
      const b = h(
        'button',
        {
          type: 'button',
          class: ['chip', 'chip-button', weekdays.has(n) ? 'chip-info' : 'chip-neutral'],
          'aria-pressed': String(weekdays.has(n)),
          onclick: () => {
            weekdays.has(n) ? weekdays.delete(n) : weekdays.add(n);
            b.className = `chip chip-button ${weekdays.has(n) ? 'chip-info' : 'chip-neutral'}`;
            b.setAttribute('aria-pressed', String(weekdays.has(n)));
          },
        },
        label,
      );
      return b;
    }),
  );
  const topicRows = classes.length
    ? h(
        'ul',
        { class: 'rows' },
        [...picks.entries()].map(([id, v]) =>
          h(
            'li',
            {},
            checkField(v.title, {
              checked: v.on,
              onchange: on => {
                v.on = on;
              },
            }).el,
            h('div', { class: 'grow' }),
            selectField(
              lt('Time needed'),
              [
                { value: 1, label: lt('Normal') },
                { value: 2, label: lt('Needs more time') },
              ],
              {
                value: v.weight,
                onchange: w => {
                  v.weight = +w;
                },
              },
            ).el,
          ),
        ),
      )
    : empty({
        icon: 'book',
        title: lt('No finished classes yet'),
        text: lt('Topics come from your finished classes. Come back after your next class.'),
      });

  mount(
    body,
    backLink('#/dates', lt('Key dates')),
    pageHead({
      title: lt('Revision plan'),
      lede: `${item.title} · ${fmtDayLabel(item.at, ZONE)} · ${lt(when.text, { n: when.n })}`,
    }),
    card(
      lt('Plan for'),
      h(
        'div',
        { class: 'stack' },
        h('div', {}, h('h3', {}, lt('Days you can study')), dayChips),
        minutes.el,
        h('div', {}, h('h3', {}, lt('Topics to cover')), topicRows),
        button(lt('Make my plan'), { kind: 'primary', icon: 'check', onclick: generate }),
      ),
    ),
    out,
  );
  if (saved.weekdays) generate();
}
