// Insights and reports for trainers and administrators: four purpose-built screens.
//   Attendance: who needs a call, who is close to losing eligibility.
//   Reports: downloads and the cohort report card.
//   Timetable: free slots and make-up classes.
//   Quizzes: how a class did, which questions to reteach.
import { h, mount, clear } from '../core/dom.js';
import { api } from '../core/api.js';
import { pageHead, card, stat } from '../ui/misc.js';
import { selectField } from '../ui/field.js';
import { segmented } from '../ui/field.js';
import { actionButton } from '../ui/button.js';
import { toast } from '../ui/toast.js';
import { lt } from '../learn/i18n.js';
import {
  num,
  timeBox,
  grid,
  pill,
  toneFor,
  pct,
  when,
  facts,
  run,
  lookup,
  downloadButton,
} from '../tools/kit.js';

export default async function tools({ root, me }) {
  const [cohorts, classes] = await Promise.all([lookup('cohorts'), lookup('sessions')]);
  const cohort = selectField(
    lt('Cohort'),
    cohorts.length ? cohorts : [{ value: '', label: lt('No cohorts yet') }],
    { value: cohorts[0]?.value },
  );
  const session = selectField(
    lt('Class'),
    classes.length ? classes : [{ value: '', label: lt('No classes yet') }],
    { value: classes[0]?.value },
  );
  const panel = h('div', { class: 'stack' });
  const screens = [
    { value: 'attendance', label: lt('Attendance'), build: attendance, needs: ['cohort'] },
    { value: 'reports', label: lt('Reports'), build: reports, needs: ['cohort', 'session'] },
    { value: 'timetable', label: lt('Timetable'), build: timetable, needs: ['cohort', 'session'] },
    { value: 'quizzes', label: lt('Quizzes'), build: quizzes, needs: ['session'] },
  ];
  const pickers = h('div', { class: 'form-grid' });
  let current = 'attendance';
  const show = v => {
    current = v;
    const s = screens.find(x => x.value === v);
    mount(
      pickers,
      ...(s.needs.includes('cohort') ? [cohort.el] : []),
      ...(s.needs.includes('session') ? [session.el] : []),
    );
    mount(panel, s.build());
  };
  const nav = segmented(screens, { value: current, onchange: show, label: lt('Insights') });
  cohort.input.addEventListener('change', () => show(current));
  session.input.addEventListener('change', () => show(current));
  root.append(
    pageHead({
      title: lt('Insights and reports'),
      lede: lt('See who needs help, download reports, plan make-up classes and review quiz results.'),
    }),
    nav.el,
    pickers,
    panel,
  );
  show(current);

  // ---------------------------------------------------------------- Attendance
  function attendance() {
    const id = cohort.value();
    const risk = h('div'),
      elig = h('div');
    run(
      risk,
      () => api.get(`/api/v1/b3/attendance/dropout-risk?cohortId=${encodeURIComponent(id)}`),
      r => {
        const rows = [...(r.students || [])].sort((a, b) => b.risk - a.risk);
        risk.append(
          card(
            lt('Who needs a call'),
            h(
              'div',
              { class: 'stack' },
              h(
                'div',
                { class: 'stats' },
                stat(lt('High risk'), rows.filter(s => String(s.band).toLowerCase() === 'high').length),
                stat(lt('Medium'), rows.filter(s => String(s.band).toLowerCase() === 'medium').length),
                stat(lt('Students'), rows.length),
              ),
              grid(
                rows.slice(0, 15),
                [
                  { label: lt('Student'), get: s => s.name },
                  { label: lt('Risk'), get: s => pill(`${s.band} · ${Math.round(s.risk)}`, toneFor(s.band)) },
                  { label: lt('Main reason'), get: s => topFactor(s.factors) },
                ],
                { emptyText: lt('No students in this cohort yet.') },
              ),
            ),
          ),
        );
      },
    );
    const minPct = num(lt('Minimum attendance to sit assessment (%)'), { value: 80, min: 0, max: 100 });
    const loadElig = () =>
      run(
        elig,
        () => api.get(`/api/v1/b3/attendance/eligibility?cohortId=${encodeURIComponent(id)}`),
        r =>
          elig.append(
            card(
              lt('Eligibility for assessment'),
              h(
                'div',
                { class: 'stack' },
                h(
                  'div',
                  { class: 'row' },
                  minPct.el,
                  actionButton(lt('Save rule'), async () => {
                    await api.put('/api/v1/b3/attendance/eligibility/config', { minPct: minPct.value() });
                    toast(lt('Rule saved'), { tone: 'success' });
                    loadElig();
                  }),
                ),
                grid(r.students || [], [
                  { label: lt('Student'), get: s => s.name },
                  { label: lt('Attendance now'), get: s => pct(s.pct) },
                  { label: lt('Must attend of the remaining'), get: s => s.needMore },
                  { label: lt('Best possible'), get: s => pct(s.bestPct) },
                  {
                    label: lt('Status'),
                    get: s =>
                      pill(
                        String(s.state).replace(/_/g, ' '),
                        /not|lost|out/i.test(s.state)
                          ? 'problem'
                          : /risk|need/i.test(s.state)
                            ? 'waiting'
                            : 'covered',
                      ),
                  },
                ]),
              ),
            ),
          ),
      );
    loadElig();
    return h('div', { class: 'stack' }, risk, elig);
  }
  const topFactor = f => {
    const e = Object.entries(f || {})
      .filter(([, v]) => typeof v === 'number')
      .sort((a, b) => b[1] - a[1])[0];
    return e ? e[0].replace(/([A-Z])/g, ' $1').toLowerCase() : '—';
  };

  // ---------------------------------------------------------------- Reports
  function reports() {
    const id = encodeURIComponent(cohort.value()),
      sid = session.value();
    const card1 = h('div'),
      score = h('div'),
      days = num(lt('Look back (days)'), { value: 30, min: 7, max: 365 });
    run(
      card1,
      () => api.get(`/api/v1/b3/reports/cohort-card?cohortId=${id}`),
      r => card1.append(card(lt('Cohort at a glance'), facts(r))),
    );
    const loadScore = () =>
      run(
        score,
        () => api.get(`/api/v1/b3/reports/trainer-scorecard?days=${days.value() || 30}`),
        r =>
          score.append(
            card(
              lt('Trainer scorecard'),
              h(
                'div',
                { class: 'stack' },
                h('div', { class: 'row' }, days.el, actionButton(lt('Update'), loadScore)),
                grid(r.cards || [], [
                  { label: lt('Trainer'), get: t => t.name },
                  { label: lt('Classes'), get: t => t.classes },
                  { label: lt('Started on time'), get: t => pct(t.onTimePct) },
                  { label: lt('Attendance'), get: t => pct(t.attendancePct) },
                  { label: lt('Clarity'), get: t => t.clarity },
                  { label: lt('Pace'), get: t => t.pace },
                  { label: lt('Quiz average'), get: t => pct(t.quizAvg) },
                ]),
              ),
            ),
          ),
      );
    if (me.role === 'admin') loadScore();
    else
      score.append(
        card(
          lt('Trainer scorecard'),
          h('p', { class: 'muted' }, lt('Visible to administrators and trainers on their own classes.')),
        ),
      );
    return h(
      'div',
      { class: 'stack' },
      card(
        lt('Downloads for this cohort'),
        h(
          'div',
          { class: 'row' },
          downloadButton(
            lt('Attendance (PDF)'),
            'GET',
            `/api/v1/b3/reports/attendance.pdf?cohortId=${id}`,
            'attendance.pdf',
          ),
          downloadButton(
            lt('Attendance (Excel)'),
            'GET',
            `/api/v1/b3/reports/attendance.xlsx?cohortId=${id}`,
            'attendance.xlsx',
          ),
          downloadButton(
            lt('Attendance (CSV)'),
            'GET',
            `/api/v1/b3/reports/attendance-long.csv?cohortId=${id}`,
            'attendance.csv',
          ),
          downloadButton(
            lt('Cohort report card (PDF)'),
            'GET',
            `/api/v1/b3/reports/cohort-card.pdf?cohortId=${id}`,
            'cohort-report-card.pdf',
          ),
        ),
      ),
      sid
        ? card(
            lt('Downloads for the selected class'),
            h(
              'div',
              { class: 'row' },
              downloadButton(
                lt('Class report (PDF)'),
                'GET',
                `/api/v1/sessions/${sid}/b3/report.pdf`,
                'class-report.pdf',
              ),
              downloadButton(
                lt('Printable roll sheet'),
                'GET',
                `/api/v1/sessions/${sid}/b3/roll-sheet`,
                'roll-sheet.html',
              ),
            ),
          )
        : null,
      card1,
      score,
    );
  }

  // ---------------------------------------------------------------- Timetable
  function timetable() {
    const dur = num(lt('Class length (minutes)'), { value: 90, min: 15, max: 480, step: 15 }),
      nd = num(lt('Look ahead (days)'), { value: 14, min: 1, max: 60 });
    const from = timeBox(lt('Earliest start'), '08:00'),
      to = timeBox(lt('Latest finish'), '17:00'),
      gap = num(lt('Gap between classes (minutes)'), { value: 15, min: 0, max: 120, step: 5 });
    const out = h('div'),
      mk = h('div'),
      mkDays = num(lt('Look ahead (days)'), { value: 14, min: 1, max: 60 });
    const find = () =>
      run(
        out,
        () =>
          api.get(
            `/api/v1/b3/sched/free-slots?cohortId=${encodeURIComponent(cohort.value())}&durationMin=${dur.value() || 90}&days=${nd.value() || 14}&dayStart=${from.value()}&dayEnd=${to.value()}&gapMin=${gap.value() ?? 15}`,
          ),
        r =>
          out.append(
            grid(
              r.slots || [],
              [
                { label: lt('Day'), get: s => s.weekday },
                { label: lt('Starts'), get: s => when(s.start) },
                { label: lt('Ends'), get: s => when(s.end) },
              ],
              { emptyText: lt('No free slot found. Try a shorter class or more days.') },
            ),
          ),
      );
    const makeup = () =>
      run(
        mk,
        () =>
          api.get(
            `/api/v1/b3/sched/makeup?sessionId=${encodeURIComponent(session.value())}&days=${mkDays.value() || 14}`,
          ),
        r =>
          mk.append(
            grid(
              r.slots || [],
              [
                { label: lt('Starts'), get: s => when(s.start) },
                { label: lt('Absent students free'), get: s => `${s.free} of ${s.of}` },
                { label: lt('Share'), get: s => pct(s.pct) },
              ],
              { emptyText: lt('No time suits the absent students.') },
            ),
          ),
      );
    return h(
      'div',
      { class: 'stack' },
      card(
        lt('Find a free time for a new class'),
        h(
          'div',
          { class: 'stack' },
          h('div', { class: 'form-grid' }, dur.el, nd.el, from.el, to.el, gap.el),
          actionButton(lt('Find free times'), find, { kind: 'primary' }),
          out,
        ),
      ),
      card(
        lt('Plan a make-up class'),
        h(
          'div',
          { class: 'stack' },
          h(
            'p',
            { class: 'muted' },
            lt('Shows the times when most of the students who missed the selected class are free.'),
          ),
          h(
            'div',
            { class: 'row' },
            mkDays.el,
            actionButton(lt('Find make-up times'), makeup, { kind: 'primary' }),
          ),
          mk,
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- Quizzes
  function quizzes() {
    const sid = session.value();
    if (!sid)
      return card(
        lt('Quiz results'),
        h('p', { class: 'muted' }, lt('Choose a class to see how its quizzes went.')),
      );
    const dist = h('div'),
      items = h('div');
    run(
      dist,
      () => api.get(`/api/v1/sessions/${sid}/assess/distribution`),
      r =>
        dist.append(
          card(
            lt('How the class scored'),
            grid(
              r.quizzes || [],
              [
                { label: lt('Quiz'), get: q => q.title },
                { label: lt('Attempts'), get: q => q.n },
                { label: lt('Average'), get: q => pct(q.mean) },
                { label: lt('Middle score'), get: q => pct(q.median) },
                { label: lt('Pass rate'), get: q => pct(q.passRate) },
              ],
              { emptyText: lt('No quiz has been taken in this class yet.') },
            ),
          ),
        ),
    );
    run(
      items,
      () => api.get(`/api/v1/sessions/${sid}/assess/items`),
      r =>
        items.append(
          card(
            lt('Questions to reteach or fix'),
            h(
              'div',
              { class: 'stack' },
              h(
                'p',
                { class: 'muted' },
                lt(
                  'Questions most students got wrong, or that do not separate strong from weak students, are listed with a note.',
                ),
              ),
              grid(
                (r.items || []).filter(i => i.flags && String(i.flags).length),
                [
                  { label: lt('Quiz'), get: i => i.quiz },
                  { label: lt('Question'), get: i => i.text },
                  { label: lt('Got it right'), get: i => pct(i.p) },
                  { label: lt('Note'), get: i => (Array.isArray(i.flags) ? i.flags.join(', ') : i.flags) },
                ],
                { emptyText: lt('No question needs attention.') },
              ),
            ),
          ),
        ),
    );
    return h('div', { class: 'stack' }, dist, items);
  }
}
