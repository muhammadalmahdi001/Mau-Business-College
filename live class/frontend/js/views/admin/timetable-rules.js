// Timetable rules: public holidays (and the college's own days off), assessment weeks per cohort, and a health check
// of the timetable against those rules and the college's working hours.
import { h, clear } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { actionButton, button } from '../../ui/button.js';
import { chip } from '../../ui/chip.js';
import { confirmDialog } from '../../ui/modal.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { grid, lookup, rowsTable, run, when } from '../../tools/kit.js';

const isoWeekOf = d => {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
};

// The checks the college asked for, each with a plain heading and what a problem row means.
export const CHECKS = [
  {
    path: '/api/v1/b9/sched/working-hours',
    title: () => lt('Classes outside working hours'),
    help: () => lt('Classes that start or end outside the hours the college teaches.'),
  },
  {
    path: '/api/v1/b9/sched/lunch-break',
    title: () => lt('Days with no lunch break'),
    help: () => lt('A cohort that teaches through the whole middle of the day.'),
  },
  {
    path: '/api/v1/b9/sched/weekends',
    title: () => lt('Weekend classes'),
    help: () => lt('Classes on Saturday or Sunday, and which trainers carry them.'),
  },
  {
    path: '/api/v1/b8/sched/holiday-shifts',
    title: () => lt('Classes on a public holiday'),
    help: () => lt('Each one is listed with a free slot it could move to.'),
  },
  {
    path: '/api/v1/b9/sched/lead-time',
    title: () => lt('How early classes are announced'),
    help: () => lt('Trainers who often schedule less than a day ahead.'),
  },
  {
    path: '/api/v1/b9/sched/cadence',
    title: () => lt('Series that are not regular'),
    help: () => lt('A weekly series with gaps or doubled weeks.'),
  },
];

export const checkTable = rows => rowsTable(rows);

export default async function timetableRules({ root }) {
  const year = h('input', {
    class: 'input',
    type: 'number',
    value: String(new Date().getFullYear()),
    min: '2000',
    max: '2100',
    'aria-label': lt('Year'),
  });
  const holidays = h('div', { class: 'stack' });
  const dateIn = h('input', { class: 'input', type: 'date', 'aria-label': lt('Date') });
  const nameIn = h('input', {
    class: 'input',
    type: 'text',
    maxlength: '80',
    placeholder: lt('For example: College open day'),
    'aria-label': lt('Name of the day'),
  });
  let blocking = false;

  const loadHolidays = () =>
    run(
      holidays,
      () => api.get(`/api/v1/b3/sched/holidays?year=${encodeURIComponent(year.value)}`),
      r => {
        blocking = !!r.block;
        const sw = h('input', { type: 'checkbox', checked: blocking, id: 'hol-block' });
        sw.addEventListener('change', async () => {
          try {
            await api.put('/api/v1/b3/auto/holiday-calendar/config', { block: sw.checked });
            toast(
              sw.checked
                ? lt('New classes cannot be booked on holidays.')
                : lt('Classes can be booked on holidays with a warning.'),
              { tone: 'success' },
            );
          } catch (e) {
            sw.checked = !sw.checked;
            toast(e.plain || e.message, { tone: 'error' });
          }
        });
        holidays.append(
          h(
            'label',
            { class: 'check', for: 'hol-block' },
            sw,
            h(
              'span',
              { class: 'check-text' },
              h('span', {}, lt('Do not allow new classes on a holiday')),
              h('span', { class: 'check-hint' }, lt('When off, trainers see a warning but can still book.')),
            ),
          ),
          grid(r.holidays || [], [
            { label: lt('Date'), get: x => x.date },
            { label: lt('Day'), get: x => x.weekday },
            { label: lt('Holiday'), get: x => x.name },
            {
              label: lt('Kind'),
              get: x =>
                x.source === 'admin'
                  ? chip(lt('College day'), 'info', 'calendar')
                  : chip(lt('Public holiday'), 'neutral', 'flag'),
            },
            {
              label: '',
              get: x =>
                x.source === 'admin'
                  ? button(lt('Remove'), {
                      small: true,
                      onclick: async () => {
                        if (
                          !(await confirmDialog({
                            title: lt('Remove this day?'),
                            text: `${x.name} (${x.date})`,
                            confirmLabel: lt('Remove'),
                            danger: true,
                          }))
                        )
                          return;
                        await api.post('/api/v1/b3/sched/holidays/extra/remove', { date: x.date });
                        toast(lt('Removed'), { tone: 'success' });
                        loadHolidays();
                      },
                    })
                  : '',
            },
          ]),
        );
      },
    );

  const addDay = async () => {
    if (!dateIn.value || nameIn.value.trim().length < 3)
      return toast(lt('Choose a date and write a name of at least 3 letters.'), { tone: 'error' });
    await api.post('/api/v1/b3/sched/holidays/extra', { date: dateIn.value, name: nameIn.value.trim() });
    toast(lt('Day added'), { tone: 'success' });
    nameIn.value = '';
    if (dateIn.value.slice(0, 4) !== year.value) year.value = dateIn.value.slice(0, 4);
    loadHolidays();
  };

  // ---- assessment weeks
  const cohorts = await lookup('cohorts');
  const cohortSel = h(
    'select',
    { class: 'input', 'aria-label': lt('Cohort') },
    cohorts.map(c => h('option', { value: c.value }, c.label)),
  );
  const weekIn = h('input', {
    class: 'input',
    type: 'week',
    value: isoWeekOf(new Date()),
    'aria-label': lt('Week'),
  });
  const weeks = h('div');
  const loadWeeks = () =>
    run(
      weeks,
      () => api.get('/api/v1/b8/sched/assessment-weeks'),
      r =>
        weeks.append(
          h(
            'p',
            { class: r.rows?.length ? 'error' : 'muted' },
            r.rows?.length
              ? lt('{a} class(es) are booked inside an assessment week:', { a: r.rows.length })
              : lt('No regular class is booked inside an assessment week.'),
          ),
          r.rows?.length
            ? grid(r.rows, [
                { label: lt('Cohort'), get: x => x.cohortId },
                { label: lt('Class'), get: x => x.title },
                { label: lt('Week'), get: x => x.week },
                { label: lt('Starts'), get: x => when(x.start) },
                { label: lt('Trainer'), get: x => x.lead },
              ])
            : null,
        ),
    );
  const addWeek = async () => {
    if (!cohortSel.value || !weekIn.value) return toast(lt('Choose a cohort and a week.'), { tone: 'error' });
    await api.post('/api/v1/b8/sched/assessment-weeks', { cohortId: cohortSel.value, week: weekIn.value });
    toast(lt('Assessment week saved for {a}', { a: cohortSel.value }), { tone: 'success' });
    loadWeeks();
  };

  // ---- health checks
  const checks = h('div', { class: 'stack' });
  const loadChecks = async () => {
    clear(checks).append(h('p', { class: 'muted', role: 'status' }, lt('Checking the timetable…')));
    const results = await Promise.all(
      CHECKS.map(c =>
        api.get(c.path).then(
          r => ({ c, r }),
          e => ({ c, e }),
        ),
      ),
    );
    clear(checks).append(
      ...results.map(({ c, r, e }) => {
        const n = r?.rows?.length || 0;
        return h(
          'details',
          { class: 'check-detail' },
          h(
            'summary',
            {},
            h('strong', {}, c.title()),
            ' ',
            e
              ? chip(lt('Could not check'), 'problem', 'alert')
              : n
                ? chip(lt('{a} to look at', { a: n }), 'waiting', 'clock')
                : chip(lt('All clear'), 'covered', 'check'),
            r?.summary ? h('span', { class: 'muted' }, ' ' + r.summary) : null,
          ),
          h('p', { class: 'muted' }, c.help()),
          e ? h('p', { class: 'error' }, e.plain || e.message) : checkTable(r.rows),
        );
      }),
    );
  };

  year.addEventListener('change', loadHolidays);
  root.append(
    card(
      lt('Public holidays and college days'),
      h(
        'div',
        { class: 'stack' },
        h(
          'p',
          { class: 'muted' },
          lt(
            'Kenyan public holidays are built in. Add days the college is closed, such as an open day or a staff retreat.',
          ),
        ),
        h(
          'div',
          { class: 'form-grid' },
          h('label', { class: 'field' }, h('span', { class: 'field-label' }, lt('Year')), year),
        ),
        holidays,
        h('h3', {}, lt('Add a college day')),
        h('div', { class: 'row' }, dateIn, nameIn, actionButton(lt('Add day'), addDay, { kind: 'primary' })),
      ),
    ),
    card(
      lt('Assessment weeks'),
      h(
        'div',
        { class: 'stack' },
        h(
          'p',
          { class: 'muted' },
          lt(
            'Mark the weeks when a cohort sits assessments. Regular classes booked in those weeks are listed so they can be moved.',
          ),
        ),
        h(
          'div',
          { class: 'row' },
          cohortSel,
          weekIn,
          actionButton(lt('Save assessment week'), addWeek, { kind: 'primary' }),
        ),
        weeks,
      ),
    ),
    card(
      lt('Timetable health'),
      h(
        'div',
        { class: 'stack' },
        h('div', { class: 'row' }, actionButton(lt('Check again'), loadChecks, { icon: 'refresh' })),
        checks,
      ),
    ),
  );
  await Promise.all([loadHolidays(), loadWeeks(), loadChecks()]);
}
