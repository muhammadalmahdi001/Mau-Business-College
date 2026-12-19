// Timetable health: is the timetable fair to students and trainers, does it follow the college rules, and what needs tidying?
// Four sub-tabs: Rules, Balance, Tidy up, and Planning tools (find a slot, plan a make-up, move a whole series, holidays and the term).
import { h } from '../../core/dom.js';
import { api } from '../../core/api.js';
import { card } from '../../ui/misc.js';
import { button, actionButton } from '../../ui/button.js';
import { confirmDialog, formDialog } from '../../ui/modal.js';
import { lt } from '../../learn/i18n.js';
import { grid } from '../../tools/kit.js';
import { question, queryOf } from '../../tools/reports.js';
import {
  checkList,
  sectioned,
  tiles,
  note,
  level,
  whenAt,
  save,
  live,
  row,
  warnNote,
} from '../../tools/watch.js';

const hours = v => (v == null ? '—' : `${v} h`);
const mins = v => (v == null ? '—' : lt('{a} min', { a: v }));
const f = (name, label, value, min = 1, max = 365) => ({ name, label, value, min, max });

// ---------- 1. Rules ----------
function rules() {
  const checks = [
    {
      id: 'hours',
      title: lt('Classes outside working hours'),
      why: lt('Classes that start too early or end too late for students travelling home.'),
      path: '/api/v1/b9/sched/working-hours',
      filters: [
        f('days', lt('Look ahead (days)'), 60),
        f('earliest', lt('Earliest start (hour)'), 7, 0, 23),
        f('latest', lt('Latest end (hour)'), 20, 1, 24),
      ],
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Cohort'), get: r => r.cohortId },
        { label: lt('Starts'), get: r => whenAt(r.start) },
        { label: lt('Problem'), get: r => r.issue },
        { label: lt('Minutes outside'), get: r => r.outsideMin },
        { label: lt('Trainer'), get: r => r.lead },
      ],
      good: lt('Every class is inside working hours.'),
    },
    {
      id: 'weekends',
      title: lt('Classes on weekends'),
      why: lt('Weekend classes need agreement from students and trainers. This lists every one.'),
      path: '/api/v1/b9/sched/weekends',
      filters: [f('days', lt('Look ahead (days)'), 90)],
      cols: [
        { label: lt('Date'), get: r => r.day },
        { label: lt('Day'), get: r => r.dow },
        { label: lt('Class'), get: r => r.title },
        { label: lt('Cohort'), get: r => r.cohortId },
        { label: lt('Trainer'), get: r => r.lead },
      ],
      good: lt('No class is on a weekend.'),
    },
    {
      id: 'lunch',
      title: lt('Cohorts with no lunch break'),
      why: lt('A cohort whose classes run through the lunch hour has no time to eat.'),
      path: '/api/v1/b9/sched/lunch-break',
      filters: [f('days', lt('Look ahead (days)'), 30)],
      cols: [
        { label: lt('Cohort'), get: r => r.cohortId },
        { label: lt('Day'), get: r => r.day },
        { label: lt('Classes over lunch'), get: r => r.classes },
        { label: lt('Block without a break'), get: r => mins(r.blockMin) },
      ],
      good: lt('Every cohort has a lunch break.'),
    },
    {
      id: 'length',
      title: lt('Classes that are too short or too long'),
      why: lt('A class under half an hour or over four hours is usually a mistake in the booking.'),
      path: '/api/v1/b9/sched/length-standard',
      filters: [
        f('days', lt('Look ahead (days)'), 90),
        f('minMin', lt('Shortest (minutes)'), 30, 5, 240),
        f('maxMin', lt('Longest (minutes)'), 240, 30, 720),
      ],
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Starts'), get: r => whenAt(r.start) },
        { label: lt('Length'), get: r => mins(r.minutes) },
        { label: lt('Problem'), get: r => r.problem },
      ],
      good: lt('Every class is a sensible length.'),
    },
    {
      id: 'rest',
      title: lt('Trainers with too little rest'),
      why: lt(
        'Too short a break between two classes, or too little sleep between a late class and an early one.',
      ),
      path: '/api/v1/b8/sched/rest-gaps',
      filters: [
        f('minBreakMin', lt('Shortest break (minutes)'), 15, 1, 120),
        f('minRestHours', lt('Shortest night’s rest (hours)'), 11, 1, 24),
        f('days', lt('Look ahead (days)'), 30),
      ],
      cols: [
        { label: lt('Trainer'), get: r => r.trainer },
        { label: lt('First class ends'), get: r => whenAt(r.first) },
        { label: lt('Next starts'), get: r => whenAt(r.next) },
        { label: lt('Gap'), get: r => mins(r.gapMin) },
        { label: lt('Rule'), get: r => r.kind },
      ],
      good: lt('Every trainer has enough rest.'),
    },
    {
      id: 'weekly',
      title: lt('Trainers teaching too many hours'),
      why: lt('Planned teaching hours per trainer per week against the limit.'),
      path: '/api/v1/b8/sched/trainer-weekly-hours',
      filters: [f('cap', lt('Limit (hours a week)'), 25, 1, 80), f('days', lt('Look ahead (days)'), 60)],
      count: r => (r.rows || []).filter(x => x.hours > x.cap).length,
      cols: [
        { label: lt('Trainer'), get: r => r.trainer },
        { label: lt('Week'), get: r => r.week },
        { label: lt('Planned'), get: r => hours(r.hours) },
        { label: lt('Limit'), get: r => hours(r.cap) },
        { label: lt('Over the limit'), get: r => (r.hours > r.cap ? level('watch', lt('Yes')) : '') },
      ],
      good: lt('No trainer is planned above the limit.'),
    },
    {
      id: 'notice',
      title: lt('Changes made with too little notice'),
      why: lt('Moving or cancelling a class with less than a day’s notice disrupts students’ plans.'),
      path: '/api/v1/b8/sched/late-notice',
      filters: [
        f('noticeHours', lt('Notice needed (hours)'), 24, 1, 168),
        f('sinceDays', lt('Look back (days)'), 30),
      ],
      cols: [
        { label: lt('Trainer'), get: r => r.trainer },
        { label: lt('Changes'), get: r => r.changes },
        { label: lt('Late'), get: r => r.late },
        { label: lt('Late share'), get: r => `${r.ratePct}%` },
      ],
      good: lt('Every change was made in good time.'),
    },
    {
      id: 'lead',
      title: lt('How far ahead classes are booked'),
      why: lt('Trainers who book classes only a day or two ahead give students little time to plan.'),
      path: '/api/v1/b9/sched/lead-time',
      filters: [f('sinceDays', lt('Look back (days)'), 120)],
      count: r => (r.rows || []).filter(x => x.under24Pct > 20).length,
      cols: [
        { label: lt('Trainer'), get: r => r.trainer },
        { label: lt('Classes'), get: r => r.sessions },
        { label: lt('Usually booked ahead'), get: r => lt('{a} days', { a: r.medianDays }) },
        { label: lt('Shortest'), get: r => hours(r.minHours) },
        { label: lt('Under 24 hours'), get: r => `${r.under24Pct}%` },
      ],
      good: lt('No classes booked in this period.'),
    },
    {
      id: 'quiet',
      title: lt('Classes during quiet times'),
      why: lt(
        'Times set aside for prayer, assembly or sport. List a window as day:from-to, such as 5:12:30-14:00 for Friday afternoon.',
      ),
      path: '/api/v1/b8/sched/quiet-windows',
      filters: [f('days', lt('Look ahead (days)'), 30)],
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Cohort'), get: r => r.cohortId },
        { label: lt('Starts'), get: r => whenAt(r.start) },
        { label: lt('Quiet time'), get: r => r.window },
        { label: lt('Overlap'), get: r => mins(r.overlapMin) },
      ],
      good: lt('No class falls in a quiet time.'),
    },
  ];
  return checkList(checks, { open: ['hours'] }).el;
}

// ---------- 2. Balance ----------
function balance() {
  const checks = [
    {
      id: 'daily',
      title: lt('Cohort days that are too full'),
      why: lt('More hours in one day than students can take in.'),
      path: '/api/v1/b8/sched/cohort-daily-load',
      filters: [f('maxHours', lt('Most hours in a day'), 6, 1, 14), f('days', lt('Look ahead (days)'), 30)],
      cols: [
        { label: lt('Cohort'), get: r => r.cohortId },
        { label: lt('Day'), get: r => r.day },
        { label: lt('Planned'), get: r => hours(r.hours) },
        { label: lt('Classes'), get: r => r.classes },
      ],
      good: lt('No cohort day is overloaded.'),
    },
    {
      id: 'fair',
      title: lt('Who gets the unpopular times'),
      why: lt('If one cohort always gets early Monday or late Friday, that is unfair.'),
      path: '/api/v1/b8/sched/slot-fairness',
      filters: [f('days', lt('Look back (days)'), 90)],
      cols: [
        { label: lt('Cohort'), get: r => r.cohortId },
        { label: lt('Classes'), get: r => r.classes },
        { label: lt('In unpopular times'), get: r => r.unpopular },
        { label: lt('Share'), get: r => `${r.share}%` },
      ],
      good: lt('Unpopular times are shared evenly.'),
    },
    {
      id: 'peak',
      title: lt('Busiest times'),
      why: lt(
        'How many classes and people at the same time, against what the rooms and the connection can take.',
      ),
      path: '/api/v1/b8/sched/peak-concurrency',
      filters: [f('capacity', lt('Most classes at once'), 6, 1, 100), f('days', lt('Look ahead (days)'), 14)],
      count: r => (r.rows || []).filter(x => x.classes > (r.capacity || Infinity)).length,
      cols: [
        { label: lt('From'), get: r => whenAt(r.bucket) },
        { label: lt('Classes'), get: r => r.classes },
        { label: lt('Expected people'), get: r => r.people },
      ],
      good: lt('No busy times in this period.'),
    },
    {
      id: 'units',
      title: lt('Hours delivered for each unit'),
      why: lt('Hours delivered and planned against the hours the unit needs.'),
      path: '/api/v1/b8/sched/unit-hours',
      count: r => (r.rows || []).filter(x => x.shortfall > 0).length,
      countWord: n => lt('{a} units short', { a: n }),
      cols: [
        { label: lt('Unit'), get: r => r.unitId },
        { label: lt('Delivered'), get: r => hours(r.delivered) },
        { label: lt('Planned'), get: r => hours(r.planned) },
        { label: lt('Needed'), get: r => hours(r.target) },
        { label: lt('Still short by'), get: r => hours(r.shortfall) },
      ],
      good: lt('No unit hours are set up yet.'),
    },
    {
      id: 'dependency',
      title: lt('Cohorts that depend on one trainer'),
      why: lt(
        'If one trainer teaches almost all of a cohort and nobody can cover, their illness stops the cohort.',
      ),
      path: '/api/v1/b9/sched/trainer-dependency',
      filters: [f('threshold', lt('Share from (%)'), 90, 50, 100)],
      cols: [
        { label: lt('Cohort'), get: r => r.cohortId },
        { label: lt('Main trainer'), get: r => r.lead },
        { label: lt('Share'), get: r => `${r.sharePct}%` },
        { label: lt('Classes'), get: r => r.sessions },
        { label: lt('Cover listed'), get: r => r.cover },
      ],
      good: lt('No cohort depends on a single trainer.'),
    },
    {
      id: 'overrun',
      title: lt('Which trainers run over time'),
      why: lt('How much longer than planned each trainer’s classes usually run.'),
      path: '/api/v1/b9/sched/overrun-league',
      filters: [f('sinceDays', lt('Look back (days)'), 90)],
      cols: [
        { label: lt('Trainer'), get: r => r.trainer },
        { label: lt('Classes'), get: r => r.classes },
        { label: lt('Usually over by'), get: r => mins(r.meanOverMin) },
        { label: lt('Middle value'), get: r => mins(r.medianOverMin) },
        { label: lt('Over 10 minutes'), get: r => `${r.over10Pct}%` },
      ],
      good: lt('No classes have finished yet.'),
    },
    {
      id: 'assess',
      title: lt('Assessment weeks'),
      why: lt(
        'Weeks with tests. If two cohorts of the same trainer test in the same week, marking piles up.',
      ),
      path: '/api/v1/b8/sched/assessment-weeks',
      filters: [f('days', lt('Look ahead (days)'), 60)],
      cols: [
        { label: lt('Cohort'), get: r => r.cohortId },
        { label: lt('Class'), get: r => r.title },
        { label: lt('Week'), get: r => r.week },
        { label: lt('Starts'), get: r => whenAt(r.start) },
        { label: lt('Trainer'), get: r => r.lead },
      ],
      good: lt('No assessment classes are booked.'),
    },
  ];
  return checkList(checks, { open: ['daily'] }).el;
}

// ---------- 3. Tidy up ----------
function tidy() {
  const holidayShifts = live('/api/v1/b8/sched/holiday-shifts', (r, box, reload) => {
    box.append(note(lt('Classes that fall on a public holiday, with a proposed new day.')));
    box.append(
      grid(
        r.rows || [],
        [
          { label: lt('Class'), get: x => x.title },
          { label: lt('Holiday'), get: x => x.holiday },
          { label: lt('Now'), get: x => whenAt(x.start) },
          { label: lt('Proposed'), get: x => whenAt(x.proposedStart) },
          {
            label: '',
            get: x =>
              button(lt('Move it'), {
                small: true,
                kind: 'primary',
                onclick: async () => {
                  if (
                    !(await confirmDialog({
                      title: lt('Move “{a}”?', { a: x.title }),
                      text: lt('Students and trainer are told about the new time.'),
                      confirmLabel: lt('Move'),
                    }))
                  )
                    return;
                  await save(
                    () =>
                      api.post('/api/v1/b8/sched/holiday-shifts/apply', { sessionId: x.sessionId || x.id }),
                    lt('Class moved'),
                    reload,
                  );
                },
              }),
          },
        ],
        { emptyText: lt('No class falls on a holiday.') },
      ),
    );
  });
  const checks = [
    {
      id: 'orphans',
      title: lt('Classes with no cohort or trainer'),
      why: lt('A class nobody owns will not show on anybody’s timetable.'),
      path: '/api/v1/b8/sched/orphans',
      filters: [f('days', lt('Look ahead (days)'), 30)],
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Cohort'), get: r => r.cohortId },
        { label: lt('Starts'), get: r => whenAt(r.start) },
        { label: lt('What is missing'), get: r => r.reason },
      ],
      good: lt('Every class has a cohort and a trainer.'),
    },
    {
      id: 'gaps',
      title: lt('A week skipped in a series'),
      why: lt('A weekly class that is missing one week in the middle.'),
      path: '/api/v1/b8/sched/series-gaps',
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Missing date'), get: r => r.missing },
        { label: lt('Weekday'), get: r => r.weekday },
      ],
      good: lt('No series has a gap.'),
    },
    {
      id: 'dur',
      title: lt('A class far from the usual length'),
      why: lt('In a weekly series, one class that is much longer or shorter than the others.'),
      path: '/api/v1/b8/sched/duration-outliers',
      filters: [
        f('tolerancePct', lt('Allow (% difference)'), 25, 5, 100),
        f('days', lt('Look ahead (days)'), 60),
      ],
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Starts'), get: r => whenAt(r.start) },
        { label: lt('Planned'), get: r => mins(r.minutes) },
        { label: lt('Usual'), get: r => mins(r.median) },
        { label: lt('Difference'), get: r => `${r.devPct}%` },
      ],
      good: lt('Every class is the usual length for its series.'),
    },
    {
      id: 'seq',
      title: lt('Class numbers that repeat or skip'),
      why: lt('“Lesson 4” twice, or no “Lesson 5”. Students will wonder which is which.'),
      path: '/api/v1/b9/sched/sequence-audit',
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Cohort'), get: r => r.cohortId },
        { label: lt('Repeated numbers'), get: r => r.duplicates },
        { label: lt('Missing numbers'), get: r => r.missing },
        { label: lt('Classes'), get: r => r.sessions },
      ],
      good: lt('All class numbers are in order.'),
    },
    {
      id: 'cadence',
      title: lt('Series that are not regular'),
      why: lt('A weekly class that sometimes comes after four days and sometimes after ten.'),
      path: '/api/v1/b9/sched/cadence',
      filters: [{ name: 'maxCv', label: lt('How uneven (0 to 1)'), value: 0.5, min: 0.1, max: 3 }],
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Sessions'), get: r => r.sessions },
        { label: lt('Usual gap'), get: r => lt('{a} days', { a: r.meanGapDays }) },
        { label: lt('Longest gap'), get: r => lt('{a} days', { a: r.longestGapDays }) },
      ],
      good: lt('Every series is regular.'),
    },
    {
      id: 'churn',
      title: lt('Classes moved again and again'),
      why: lt('A class moved three times is a class students will miss.'),
      path: '/api/v1/b9/sched/reschedule-churn',
      filters: [
        f('minMoves', lt('Moved at least (times)'), 2, 2, 20),
        f('sinceDays', lt('Look back (days)'), 180),
      ],
      cols: [
        { label: lt('Class'), get: r => r.title },
        { label: lt('Times moved'), get: r => r.moves },
        { label: lt('Total shift'), get: r => hours(r.shiftHours) },
        { label: lt('Last reason'), get: r => r.lastReason },
        { label: lt('Moved by'), get: r => r.lastBy },
      ],
      good: lt('No class has been moved repeatedly.'),
    },
  ];
  const shift = (() => {
    const classId = h('input', {
      class: 'input',
      type: 'text',
      placeholder: lt('Series number'),
      'aria-label': lt('Series number'),
    });
    const by = h('input', {
      class: 'input',
      type: 'number',
      value: 60,
      step: 15,
      'aria-label': lt('Move by (minutes, negative for earlier)'),
    });
    const force = h('input', { type: 'checkbox', id: 'force-shift' });
    const out = h('div', { class: 'stack' });
    const body = () => ({ classId: classId.value.trim(), shiftMin: Number(by.value) });
    return card(
      lt('Move a whole series'),
      h(
        'div',
        { class: 'stack' },
        note(
          lt(
            'Shifts every future class in a series by the same number of minutes. Preview first: clashes with other classes are listed.',
          ),
        ),
        h(
          'div',
          { class: 'grid-2' },
          h('label', { class: 'field' }, h('span', { class: 'field-label' }, lt('Series')), classId),
          h(
            'label',
            { class: 'field' },
            h('span', { class: 'field-label' }, lt('Move by (minutes, negative for earlier)')),
            by,
          ),
        ),
        h(
          'label',
          { class: 'check-inline', for: 'force-shift' },
          force,
          ' ',
          lt('Move even if there are clashes'),
        ),
        row(
          actionButton(lt('Preview'), async () => {
            try {
              const r = await api.get(
                `/api/v1/b8/sched/series-shift/preview?classId=${encodeURIComponent(body().classId)}&shiftMin=${body().shiftMin}`,
              );
              out.replaceChildren(
                grid(
                  r.rows || [],
                  [
                    { label: lt('Now'), get: x => whenAt(x.from) },
                    { label: lt('After'), get: x => whenAt(x.to) },
                    {
                      label: lt('Clashes'),
                      get: x => (x.clashes?.length ? level('watch', String(x.clashes.length)) : lt('None')),
                    },
                  ],
                  { emptyText: lt('No future classes in this series.') },
                ),
              );
            } catch (e) {
              out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
            }
          }),
          actionButton(
            lt('Move the series'),
            async () => {
              if (
                !(await confirmDialog({
                  title: lt('Move every future class?'),
                  text: lt('Students and trainers are told about each new time.'),
                  confirmLabel: lt('Move them'),
                }))
              )
                return;
              await save(
                () => api.post('/api/v1/b8/sched/series-shift/apply', { ...body(), force: force.checked }),
                lt('Series moved'),
              );
            },
            { kind: 'primary' },
          ),
        ),
        out,
      ),
    );
  })();
  return h(
    'div',
    { class: 'stack' },
    card(lt('Things to tidy'), checkList(checks, { open: ['orphans'] }).el),
    card(lt('Classes on public holidays'), holidayShifts.el),
    shift,
  );
}

// ---------- 4. Planning tools ----------
function planning() {
  const tool = (title, lede, fields, path, cols, empty) => {
    const qs = fields.map(question);
    const out = h('div', { class: 'stack' });
    return card(
      title,
      h(
        'div',
        { class: 'stack' },
        note(lede),
        h(
          'div',
          { class: 'grid-2' },
          qs.map(q => q.el),
        ),
        actionButton(
          lt('Show'),
          async () => {
            const lack = qs.filter(q => q.field.required && q.value() === '');
            if (lack.length) {
              out.replaceChildren(
                warnNote(lt('Please fill in: {a}.', { a: lack.map(q => q.field.label).join(', ') })),
              );
              return;
            }
            try {
              const r = await api.get(path + '?' + queryOf(qs));
              out.replaceChildren(grid(r.rows || [], cols, { emptyText: empty }));
            } catch (e) {
              out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
            }
          },
          { kind: 'primary' },
        ),
        out,
      ),
    );
  };
  const fld = (name, label, kind, value, required = true) => ({ name, label, kind, value, required });
  const free = tool(
    lt('Find a free time for a cohort'),
    lt('Times when the cohort, the trainer and the room are all free.'),
    [
      fld('cohortId', lt('Cohort'), 'cohort', null),
      fld('durationMin', lt('Length (minutes)'), 'number', 90, false),
      fld('days', lt('Look ahead (days)'), 'number', 7, false),
      fld('dayStart', lt('Earliest'), 'text', '08:00', false),
      fld('dayEnd', lt('Latest'), 'text', '17:00', false),
      fld('gapMin', lt('Gap between classes (minutes)'), 'number', 10, false),
    ],
    '/api/v1/b3/sched/free-slots',
    [
      { label: lt('Day'), get: r => r.weekday },
      { label: lt('From'), get: r => whenAt(r.start) },
      { label: lt('Until'), get: r => whenAt(r.end) },
    ],
    lt('No free time found. Try a shorter class or more days.'),
  );
  const makeup = tool(
    lt('Plan a make-up class'),
    lt('For a class that was cancelled or missed: the times when most absent students are free.'),
    [
      fld('sessionId', lt('Class'), 'session', null),
      fld('days', lt('Look ahead (days)'), 'number', 10, false),
    ],
    '/api/v1/b3/sched/makeup',
    [
      { label: lt('From'), get: r => whenAt(r.start) },
      { label: lt('Free'), get: r => lt('{a} of {b}', { a: r.free, b: r.of }) },
      { label: lt('Share'), get: r => `${r.pct}%` },
    ],
    lt('No time found.'),
  );
  const subs = tool(
    lt('Who can cover a class?'),
    lt('Trainers ranked by how free they are and whether they have taught this cohort.'),
    [fld('sessionId', lt('Class'), 'session', null)],
    '/api/v1/b3/sched/substitutes',
    [
      { label: lt('Trainer'), get: r => r.name },
      { label: lt('Score'), get: r => r.score },
      { label: lt('Classes that week'), get: r => r.weekClasses },
      { label: lt('That day'), get: r => r.dayClasses },
      { label: lt('Taught this cohort'), get: r => (r.taughtCohort ? lt('Yes') : '') },
    ],
    lt('No trainer is free.'),
  );
  const load = tool(
    lt('How loaded is a cohort?'),
    lt('Hours and classes per day, with days over the limit marked.'),
    [
      fld('cohortId', lt('Cohort'), 'cohort', null),
      fld('days', lt('Look ahead (days)'), 'number', 28, false),
      fld('maxDay', lt('Most hours in a day'), 'number', 6, false),
      fld('maxWeek', lt('Most hours in a week'), 'number', 25, false),
    ],
    '/api/v1/b3/sched/cohort-load',
    [
      { label: lt('Day'), get: r => r.day },
      { label: lt('Hours'), get: r => hours(r.hours) },
      { label: lt('Classes'), get: r => r.classes },
      { label: lt('Note'), get: r => r.flag },
    ],
    lt('Nothing planned.'),
  );
  const weeks = tool(
    lt('Hours in each teaching week'),
    lt('Planned and delivered hours against the target, week by week.'),
    [fld('cohortId', lt('Cohort'), 'cohort', null)],
    '/api/v1/b3/sched/teaching-weeks',
    [
      { label: lt('Week'), get: r => r.week },
      { label: lt('Planned'), get: r => hours(r.planned) },
      { label: lt('Delivered'), get: r => hours(r.delivered) },
      { label: lt('Classes'), get: r => r.classes },
      { label: lt('Note'), get: r => r.flag },
    ],
    lt('No teaching weeks set up. Set the term below.'),
  );
  const weekday = tool(
    lt('Classes by weekday'),
    lt('If most classes are on two days, the other days are empty and those two are crowded.'),
    [fld('cohortId', lt('Cohort'), 'cohort', null)],
    '/api/v1/b9/sched/weekday-balance',
    [
      { label: lt('Weekday'), get: r => r.day },
      { label: lt('Classes'), get: r => r.classes },
      { label: lt('Hours'), get: r => hours(r.hours) },
    ],
    lt('No classes yet.'),
  );
  const emptyDays = tool(
    lt('Days with no class at all'),
    lt('Weekdays when this cohort has nothing, in the days ahead.'),
    [
      fld('cohortId', lt('Cohort'), 'cohort', null),
      fld('days', lt('Look ahead (days)'), 'number', 28, false),
    ],
    '/api/v1/b9/sched/quiet-weekdays',
    [
      { label: lt('Date'), get: r => r.day },
      { label: lt('Weekday'), get: r => r.dow },
    ],
    lt('Every weekday has a class.'),
  );
  const holidays = live(`/api/v1/b3/sched/holidays?year=${new Date().getFullYear()}`, (r, box, reload) => {
    box.append(
      grid(r.holidays || [], [
        { label: lt('Date'), get: x => x.date },
        { label: lt('Day'), get: x => x.weekday },
        { label: lt('Holiday'), get: x => x.name },
        { label: lt('Added by'), get: x => (x.source === 'extra' ? lt('The college') : lt('Public')) },
        {
          label: '',
          get: x =>
            x.source === 'extra'
              ? button(lt('Remove'), {
                  small: true,
                  kind: 'danger-outline',
                  onclick: async () => {
                    await save(
                      () => api.post('/api/v1/b3/sched/holidays/extra/remove', { date: x.date }),
                      lt('Holiday removed'),
                      reload,
                    );
                  },
                })
              : '',
        },
      ]),
    );
    box.append(
      button(lt('Add a college holiday'), {
        onclick: async () => {
          const v = await formDialog({
            title: lt('Add a college holiday'),
            fields: [
              { name: 'date', label: lt('Date'), type: 'date', required: true },
              { name: 'name', label: lt('Name'), required: true },
            ],
            submitLabel: lt('Add'),
          });
          if (v)
            await save(() => api.post('/api/v1/b3/sched/holidays/extra', v), lt('Holiday added'), reload);
        },
      }),
    );
  });
  const term = card(
    lt('The term'),
    h(
      'div',
      { class: 'stack' },
      note(
        lt('When the term starts, how many weeks it has, and how many hours a week each cohort should have.'),
      ),
      button(lt('Set the term'), {
        onclick: async () => {
          const v = await formDialog({
            title: lt('Set the term'),
            fields: [
              { name: 'termStart', label: lt('First day'), type: 'date', required: true },
              { name: 'weeks', label: lt('Number of weeks'), type: 'number', value: 13, min: 1, max: 52 },
              { name: 'targetHoursPerWeek', label: lt('Hours a week per cohort (optional)'), type: 'number' },
            ],
            submitLabel: lt('Save term'),
          });
          if (!v) return;
          const body = { termStart: v.termStart, weeks: Number(v.weeks) };
          if (v.targetHoursPerWeek) body.targetHoursPerWeek = Number(v.targetHoursPerWeek);
          await save(() => api.put('/api/v1/b3/sched/term', body), lt('Term saved'));
        },
      }),
    ),
  );
  return h(
    'div',
    { class: 'stack' },
    free,
    makeup,
    subs,
    load,
    weekday,
    emptyDays,
    weeks,
    card(lt('Holidays this year'), holidays.el),
    term,
  );
}

export default async function timetable(ctx) {
  const { root } = ctx;
  root.append(note(lt('Is the timetable fair, and does it follow the college rules?')));
  sectioned(
    root,
    ctx,
    [
      { id: 'rules', label: lt('Rules'), build: () => rules() },
      { id: 'balance', label: lt('Balance'), build: () => balance() },
      { id: 'tidy', label: lt('Tidy up'), build: () => tidy() },
      { id: 'plan', label: lt('Planning tools'), build: () => planning() },
    ],
    { label: lt('Timetable sections'), idPrefix: 'tt' },
  );
}
