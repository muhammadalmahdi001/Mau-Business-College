// Trainer planning: book leave and see which classes it leaves uncovered, find the times a cohort actually turns up for,
// check what moving a class would do to attendance, and look back at why classes started late.
import { h, mount, clear } from '../core/dom.js';
import { api } from '../core/api.js';
import { fmtDate, fmtDateTime } from '../core/format.js';
import { pageHead, card } from '../ui/misc.js';
import { actionButton } from '../ui/button.js';
import { selectField, textField, dateTimeField } from '../ui/field.js';
import { chip } from '../ui/chip.js';
import { banner } from '../ui/banner.js';
import { confirmDialog } from '../ui/modal.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';
import { group, figures, verdict, bar, rowsTable, percent } from '../tools/desk/kit.js';

const KIND = {
  annual: lt('Annual leave'),
  sick: lt('Sick leave'),
  study: lt('Study leave'),
  other: lt('Other'),
};
const LATE = {
  on_time: lt('On time'),
  lead_late: lt('The trainer was late'),
  room_late: lt('The room opened late'),
  waited_for_students: lt('Waited for students'),
};
const say = e =>
  ({
    bad_dates: lt('The end must not be before the start.'),
    leave_already_over: lt('That leave is already over.'),
    cohortId_required: lt('Choose a cohort.'),
    bad_newStart: lt('Choose the new start time.'),
  })[e.message] ||
  e.plain ||
  e.message;
const dayInput = (label, v) => textField(label, { type: 'date', value: v });
const iso = ms => new Date(ms).toISOString().slice(0, 10);

export default async function trainerPlanning({ root, me }) {
  const body = h('div', { class: 'stack' });
  mount(
    root,
    pageHead({
      title: lt('Planning'),
      lede: lt('Leave, better class times, and the effect of moving a class.'),
    }),
    body,
  );
  let cohorts = [];
  let upcoming = [];
  try {
    [cohorts, upcoming] = await Promise.all([
      api.get('/api/v1/cohorts').then(r => r.cohorts),
      api.get('/api/v1/dashboard/upcoming').then(r => r.sessions),
    ]);
  } catch (e) {
    return void body.append(banner('problem', lt('Could not load your planning data.'), say(e)));
  }
  const cohortPick = () =>
    selectField(
      lt('Cohort'),
      cohorts.map(c => ({ value: c.cohortId, label: `${c.course} · ${c.unit}` })),
      { value: cohorts[0]?.cohortId },
    );

  // ---- Leave
  const leave = () => {
    const list = h('div', { class: 'stack', 'aria-live': 'polite' });
    const load = async () => {
      clear(list).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
      try {
        const r = await api.get('/api/v1/b7/trainer/leave');
        clear(list).append(
          rowsTable(
            r.rows,
            [
              ...(me.role === 'admin' ? [{ label: lt('Trainer'), get: x => x.name }] : []),
              { label: lt('From'), get: x => fmtDate(x.from) },
              { label: lt('To'), get: x => fmtDate(x.to) },
              { label: lt('Kind'), get: x => KIND[x.kind] || x.kind },
              { label: lt('Classes affected'), get: x => x.affected, align: 'end' },
              {
                label: lt('Cover found'),
                get: x =>
                  x.affected
                    ? chip(
                        `${x.covered} / ${x.affected}`,
                        x.covered >= x.affected ? 'covered' : 'waiting',
                        x.covered >= x.affected ? 'check' : 'alert',
                      )
                    : '—',
              },
              {
                label: '',
                get: x =>
                  actionButton(
                    lt('Cancel leave'),
                    async () => {
                      const ok = await confirmDialog({
                        title: lt('Cancel this leave?'),
                        text: lt('Classes that were waiting for cover go back to you.'),
                        confirmLabel: lt('Cancel the leave'),
                      });
                      if (!ok) return;
                      try {
                        await api.del(`/api/v1/b7/trainer/leave/${x.id}`);
                        toast(lt('Leave cancelled.'));
                        load();
                      } catch (e) {
                        toast(say(e), { tone: 'error' });
                      }
                    },
                    { small: true },
                  ),
              },
            ],
            { emptyText: lt('No leave booked.') },
          ),
        );
      } catch (e) {
        clear(list).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    load();
    const from = dayInput(lt('First day away'), iso(Date.now() + 86400000));
    const to = dayInput(lt('Last day away'), iso(Date.now() + 86400000));
    const kind = selectField(
      lt('Kind'),
      Object.entries(KIND).map(([value, label]) => ({ value, label })),
      { value: 'annual' },
    );
    const result = h('div', { 'aria-live': 'polite' });
    return {
      el: h(
        'div',
        { class: 'stack' },
        card(lt('Your leave'), list),
        card(
          lt('Book leave'),
          h(
            'div',
            { class: 'stack' },
            h(
              'p',
              { class: 'muted' },
              lt('Classes that fall in these days are marked for cover and a substitute is proposed.'),
            ),
            h('div', { class: 'grid-3' }, from.el, to.el, kind.el),
            actionButton(
              lt('Book the leave'),
              async () => {
                clear(result);
                try {
                  const r = await api.post('/api/v1/b7/trainer/leave', {
                    from: from.value(),
                    to: to.value(),
                    kind: kind.value(),
                  });
                  clear(result).append(
                    r.affected
                      ? verdict(
                          'warn',
                          lt('{a} class(es) fall in these days.', { a: r.affected }),
                          lt('{a} substitute proposal(s) were made.', { a: r.proposed }),
                        )
                      : verdict('ok', lt('No class falls in these days.')),
                  );
                  load();
                } catch (e) {
                  clear(result).append(h('p', { class: 'error', role: 'alert' }, say(e)));
                }
              },
              { kind: 'primary' },
            ),
            result,
          ),
        ),
      ),
      stop() {},
    };
  };

  // ---- Better times
  const times = () => {
    const cohort = cohortPick();
    const len = selectField(
      lt('Class length'),
      [30, 45, 60, 90, 120].map(m => ({ value: m, label: lt('{a} minutes', { a: m }) })),
      { value: 60 },
    );
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    const run = async () => {
      clear(out).append(h('p', { class: 'muted', role: 'status' }, lt('Working it out…')));
      try {
        const r = await api.get(
          `/api/v1/b7/trainer/slot-suggestions?cohortId=${encodeURIComponent(cohort.value())}&durationMin=${len.value()}`,
        );
        clear(out).append(
          r.slots.length
            ? rowsTable(r.slots, [
                { label: lt('When'), get: s => fmtDateTime(s.start) },
                { label: lt('Day'), get: s => s.weekday },
                {
                  label: lt('Expected to come'),
                  get: s =>
                    bar('', s.expectedAttendancePct, {
                      text: percent(s.expectedAttendancePct),
                      tone: s.expectedAttendancePct >= 70 ? 'ok' : 'warn',
                    }),
                },
                { label: lt('Based on'), get: s => s.basis },
              ])
            : verdict('info', lt('No free slot found in the next two weeks.')),
        );
      } catch (e) {
        clear(out).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    return {
      el: card(
        lt('When will most students come?'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt(
              'Free times in your diary, best first, using how well this cohort has turned up at each time of the week.',
            ),
          ),
          h('div', { class: 'grid-2' }, cohort.el, len.el),
          actionButton(lt('Find good times'), run, { kind: 'primary' }),
          out,
        ),
      ),
      stop() {},
    };
  };

  // ---- Move a class
  const move = () => {
    const out = h('div', { class: 'stack', 'aria-live': 'polite' });
    if (!upcoming.length)
      return {
        el: card(lt('Move a class'), h('p', { class: 'muted' }, lt('You have no upcoming class to move.'))),
        stop() {},
      };
    const which = selectField(
      lt('Class'),
      upcoming.map(s => ({ value: s.id, label: `${s.title} · ${fmtDateTime(s.plannedStart)}` })),
      { value: upcoming[0].id },
    );
    const when = dateTimeField(lt('New start'));
    const run = async () => {
      clear(out);
      const at = when.timestamp();
      if (!at)
        return void out.append(h('p', { class: 'error', role: 'alert' }, lt('Choose the new start time.')));
      try {
        const { result: r } = await api.get(
          `/api/v1/b7/trainer/reschedule-estimate?sid=${which.value()}&newStart=${encodeURIComponent(new Date(at).toISOString())}`,
        );
        const d = r.expectedChangeInStudents;
        out.append(
          d == null
            ? verdict(
                'info',
                lt('Not enough history to say.'),
                lt('This cohort has too few classes at these times.'),
              )
            : verdict(
                d >= 0 ? 'ok' : 'warn',
                d >= 0
                  ? lt('About {a} more student(s) should come.', { a: Math.abs(d) })
                  : lt('About {a} fewer student(s) are likely to come.', { a: Math.abs(d) }),
              ),
          figures([
            { label: lt('Students in the cohort'), value: r.students },
            {
              label: lt('Usually come now'),
              value: r.currentSlot == null ? '—' : percent(r.currentSlot.pct ?? r.currentSlot),
            },
            {
              label: lt('Would come then'),
              value: r.newSlot == null ? '—' : percent(r.newSlot.pct ?? r.newSlot),
            },
          ]),
          h(
            'p',
            { class: 'muted small' },
            lt('This is only an estimate. The class is not moved; change its time from the class page.'),
          ),
        );
      } catch (e) {
        out.append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    return {
      el: card(
        lt('What if I move a class?'),
        h(
          'div',
          { class: 'stack' },
          which.el,
          when.el,
          actionButton(lt('Estimate the effect'), run, { kind: 'primary' }),
          out,
        ),
      ),
      stop() {},
    };
  };

  // ---- Late starts
  const late = () => {
    const cohort = cohortPick();
    const pattern = h('div', { class: 'stack', 'aria-live': 'polite' });
    const one = h('div', { class: 'stack', 'aria-live': 'polite' });
    const loadPattern = async () => {
      clear(pattern).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
      try {
        const r = await api.get(
          `/api/v1/b7/trainer/late-start-pattern?cohortId=${encodeURIComponent(cohort.value())}`,
        );
        clear(pattern).append(
          rowsTable(
            r.rows,
            [
              { label: lt('Reason'), get: x => LATE[x.reason] || String(x.reason).replace(/_/g, ' ') },
              { label: lt('Classes'), get: x => x.classes, align: 'end' },
              { label: lt('Average delay'), get: x => lt('{a} min', { a: x.avgDelayMin }), align: 'end' },
            ],
            { emptyText: lt('No class of this cohort has started late.') },
          ),
        );
      } catch (e) {
        clear(pattern).append(h('p', { class: 'error', role: 'alert' }, say(e)));
      }
    };
    cohort.el.querySelector('select')?.addEventListener('change', loadPattern);
    loadPattern();
    const which = upcoming.length
      ? selectField(
          lt('A class from your diary'),
          upcoming.map(s => ({ value: s.id, label: `${s.title} · ${fmtDateTime(s.plannedStart)}` })),
          { value: upcoming[0].id },
        )
      : null;
    return {
      el: h(
        'div',
        { class: 'stack' },
        card(lt('Why classes started late'), h('div', { class: 'stack' }, cohort.el, pattern)),
        which
          ? card(
              lt('One class'),
              h(
                'div',
                { class: 'stack' },
                which.el,
                actionButton(lt('How did it start?'), async () => {
                  clear(one);
                  try {
                    const { result: r } = await api.get(`/api/v1/b7/trainer/late-start?sid=${which.value()}`);
                    one.append(
                      verdict(r.delayMin > 5 ? 'warn' : 'ok', r.text),
                      figures([
                        { label: lt('Planned'), value: fmtDateTime(r.plannedStart) },
                        { label: lt('Went live'), value: fmtDateTime(r.liveAt) },
                        { label: lt('Delay'), value: lt('{a} min', { a: r.delayMin }) },
                      ]),
                    );
                  } catch (e) {
                    one.append(h('p', { class: 'error', role: 'alert' }, say(e)));
                  }
                }),
                one,
              ),
            )
          : null,
      ),
      stop() {},
    };
  };

  const g = group(
    [
      { id: 'leave', label: lt('Leave'), build: leave },
      { id: 'times', label: lt('Good times'), build: times },
      { id: 'move', label: lt('Move a class'), build: move },
      { id: 'late', label: lt('Late starts'), build: late },
    ],
    { label: lt('Planning'), prefix: 'plan' },
  );
  body.append(g.el);
  return () => g.stop();
}
