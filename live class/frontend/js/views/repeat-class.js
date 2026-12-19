// Repeat a class: turn a class that has been scheduled once into a series. Pick a pattern (the same date each month, the
// same weekday each month, or chosen days of the week), how many classes, and whether to skip public holidays. Dates that
// would clash with the trainer, the cohort or the room are skipped and listed with the reason, so nothing is double-booked.
import { h, mount, clear } from '../core/dom.js';
import { api } from '../core/api.js';
import { fmtDateTime } from '../core/format.js';
import { pageHead, card } from '../ui/misc.js';
import { actionButton } from '../ui/button.js';
import { selectField, textField, checkField, segmented } from '../ui/field.js';
import { banner } from '../ui/banner.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';
import { figures, verdict, rowsTable } from '../tools/desk/kit.js';

const DAYS = [
  lt('Sunday'),
  lt('Monday'),
  lt('Tuesday'),
  lt('Wednesday'),
  lt('Thursday'),
  lt('Friday'),
  lt('Saturday'),
];
const WHY = {
  public_holiday: lt('Public holiday'),
  conflict: lt('Clashes with another class, the trainer or the room'),
};
const say = e =>
  ({
    class_has_no_first_session: lt('This class has no first session to copy the time from.'),
    weekdays_required: lt('Choose at least one day of the week.'),
  })[e.message] ||
  e.plain ||
  e.message;

export default async function repeatClass({ root }) {
  const body = h('div', { class: 'stack' });
  mount(
    root,
    pageHead({
      title: lt('Repeat a class'),
      lede: lt(
        'Make a series from a class you have already scheduled once. The time of day and length are copied from its first session.',
      ),
    }),
    body,
  );
  let classes = [];
  try {
    const seen = new Map();
    for (const x of (await api.get('/api/v1/dashboard/upcoming')).sessions || [])
      if (!seen.has(x.classId)) seen.set(x.classId, { id: x.classId, title: x.title, start: x.plannedStart });
    classes = [...seen.values()];
  } catch (e) {
    return void body.append(banner('problem', lt('Could not load your classes.'), say(e)));
  }
  if (!classes.length)
    return void body.append(
      banner('info', lt('You have no scheduled class to repeat.'), lt('Schedule a class first.')),
    );

  const which = selectField(
    lt('Class'),
    classes.map(c => ({ value: c.id, label: c.title })),
    { value: classes[0].id },
  );
  const mode = segmented(
    [
      { value: 'monthly-date', label: lt('Same date each month') },
      { value: 'monthly-weekday', label: lt('Same weekday each month') },
      { value: 'custom-weekdays', label: lt('Chosen days of the week') },
    ],
    { value: 'monthly-date', label: lt('How it repeats') },
  );
  const days = DAYS.map((d, i) => ({ i, f: checkField(d, { checked: i === 1 }) }));
  const daysBox = h(
    'fieldset',
    { class: 'stack' },
    h('legend', {}, lt('Which days')),
    days.map(x => x.f.el),
  );
  const every = selectField(
    lt('Every how many weeks'),
    [1, 2, 3, 4].map(n => ({
      value: n,
      label: n === 1 ? lt('Every week') : lt('Every {a} weeks', { a: n }),
    })),
    { value: 1 },
  );
  const count = textField(lt('How many classes to add'), {
    type: 'number',
    value: '6',
    min: 1,
    max: 36,
    hint: lt('Up to 36. Skipped dates do not count.'),
  });
  const holidays = checkField(lt('Skip public holidays'), { checked: true });
  const out = h('div', { class: 'stack', 'aria-live': 'polite' });
  const hint = h('p', { class: 'muted' });
  const sync = () => {
    const custom = mode.value() === 'custom-weekdays';
    daysBox.hidden = !custom;
    every.el.hidden = !custom;
    hint.textContent = {
      'monthly-date': lt('For example: the 15th of every month.'),
      'monthly-weekday': lt('For example: the second Tuesday of every month.'),
      'custom-weekdays': lt('For example: every Monday and Wednesday.'),
    }[mode.value()];
  };
  mode.el.addEventListener('click', () => setTimeout(sync));
  sync();

  body.append(
    card(
      lt('Make the series'),
      h(
        'div',
        { class: 'stack' },
        which.el,
        mode.el,
        hint,
        daysBox,
        every.el,
        count.el,
        holidays.el,
        actionButton(
          lt('Add the classes'),
          async () => {
            clear(out);
            const n = Math.max(1, Math.min(36, Number(count.value()) || 6));
            const payload = { mode: mode.value(), count: n, skipHolidays: holidays.value() };
            if (mode.value() === 'custom-weekdays') {
              payload.weekdays = days
                .filter(x => x.f.value())
                .map(x => x.i)
                .join(',');
              payload.everyWeeks = Number(every.value());
            }
            if (mode.value() === 'custom-weekdays' && !payload.weekdays)
              return void out.append(
                h('p', { class: 'error', role: 'alert' }, say({ message: 'weekdays_required' })),
              );
            const title = classes.find(c => c.id === which.value())?.title;
            const ok = await confirmDialog({
              title: lt('Add up to {a} class(es)?', { a: n }),
              text: lt(
                'They are added to “{a}” now and students are told. You can cancel any of them later.',
                { a: title },
              ),
              confirmLabel: lt('Add them'),
            });
            if (!ok) return;
            try {
              const r = await api.post(`/api/v1/classes/${which.value()}/b6/recurrence`, payload);
              toast(lt('{a} class(es) added.', { a: r.created.length }));
              out.append(
                r.created.length
                  ? verdict(
                      'ok',
                      lt('{a} class(es) added.', { a: r.created.length }),
                      r.skipped.length ? lt('{a} date(s) were skipped.', { a: r.skipped.length }) : null,
                    )
                  : verdict(
                      'warn',
                      lt('No class could be added.'),
                      lt('Every date was skipped. Try another pattern.'),
                    ),
                figures([
                  { label: lt('Added'), value: r.created.length, tone: 'ok' },
                  {
                    label: lt('Skipped'),
                    value: r.skipped.length,
                    tone: r.skipped.length ? 'warn' : undefined,
                  },
                ]),
                r.created.length
                  ? rowsTable(r.created, [
                      { label: lt('Class number'), get: x => x.seq, align: 'end' },
                      { label: lt('Starts'), get: x => fmtDateTime(x.plannedStart) },
                    ])
                  : null,
                r.skipped.length
                  ? h(
                      'div',
                      {},
                      h('h4', {}, lt('Skipped dates')),
                      rowsTable(r.skipped, [
                        { label: lt('Date'), get: x => fmtDateTime(x.start) },
                        { label: lt('Why'), get: x => WHY[x.why] || x.why },
                      ]),
                    )
                  : null,
              );
            } catch (e) {
              out.append(h('p', { class: 'error', role: 'alert' }, say(e)));
            }
          },
          { kind: 'primary' },
        ),
        out,
      ),
    ),
  );
  return null;
}
