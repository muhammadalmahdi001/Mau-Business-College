// Cohort insights: a picture of one cohort for the class teacher. Who needs help first, how attendance relates to quiz
// results, how many students stay as the term goes on, which hours work best, and watch lists for the quiet, the late and the lost.
// Every number is measured by the system; nothing here is a grade or a judgement of a person.
import { h, svg } from '../core/dom.js';
import { api } from '../core/api.js';
import { pageHead, card } from '../ui/misc.js';
import { chip } from '../ui/chip.js';
import { tabs } from '../ui/tabs.js';
import { button } from '../ui/button.js';
import { barChart, hbars, sparkline } from '../ui/charts.js';
import { lt } from '../learn/i18n.js';
import { grid, lookup, when } from '../tools/kit.js';
import { navigate } from '../core/router.js';

const note = t => h('p', { class: 'muted' }, t);
const tiles = pairs =>
  h(
    'div',
    { class: 'stat-row' },
    pairs.map(([label, value, sub]) =>
      h(
        'div',
        { class: 'stat' },
        h('div', { class: 'stat-label' }, label),
        h('div', { class: 'stat-value' }, value ?? '—'),
        sub ? h('div', { class: 'stat-sub' }, sub) : null,
      ),
    ),
  );
const pct = v => (v == null ? '—' : `${Math.round(v * 10) / 10}%`);
const list = v => (Array.isArray(v) ? v.join(', ') : (v ?? '—'));

// A box that loads for the chosen cohort, and says so plainly if it cannot.
function panel(title, lede, load, draw) {
  const body = h('div', { class: 'stack' }, h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
  const go = async cohortId => {
    body.replaceChildren(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
    try {
      const r = await load(cohortId);
      body.replaceChildren();
      draw(r, body);
    } catch (e) {
      body.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  };
  return { el: card(title, h('div', { class: 'stack' }, lede ? note(lede) : null, body)), go };
}
const cohortGet = path => id => api.get(`${path}?cohortId=${encodeURIComponent(id)}`);

// ---------- charts drawn here, because they need more than bars ----------
// Each dot is a student: across is attendance, up is quiz result. The lines are the middle of the cohort.
function scatter(students, medX, medY) {
  const W = 520,
    H = 320,
    p = { l: 44, r: 12, t: 12, b: 38 };
  const x = v => p.l + (Math.max(0, Math.min(100, v)) / 100) * (W - p.l - p.r);
  const y = v => H - p.b - (Math.max(0, Math.min(100, v)) / 100) * (H - p.t - p.b);
  const s = svg('svg', {
    class: 'chart',
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': lt('Attendance against quiz result, one dot for each student'),
  });
  [0, 25, 50, 75, 100].forEach(t => {
    s.append(
      svg('line', {
        x1: p.l,
        x2: W - p.r,
        y1: y(t),
        y2: y(t),
        stroke: 'var(--line, #ddd)',
        'stroke-width': 1,
      }),
    );
    s.append(
      svg(
        'text',
        { x: p.l - 6, y: y(t) + 4, 'text-anchor': 'end', 'font-size': 11, fill: 'currentColor' },
        String(t),
      ),
    );
    s.append(
      svg(
        'text',
        { x: x(t), y: H - p.b + 16, 'text-anchor': 'middle', 'font-size': 11, fill: 'currentColor' },
        String(t),
      ),
    );
  });
  s.append(
    svg('line', {
      x1: x(medX),
      x2: x(medX),
      y1: p.t,
      y2: H - p.b,
      stroke: 'currentColor',
      'stroke-dasharray': '4 4',
      opacity: 0.5,
    }),
  );
  s.append(
    svg('line', {
      x1: p.l,
      x2: W - p.r,
      y1: y(medY),
      y2: y(medY),
      stroke: 'currentColor',
      'stroke-dasharray': '4 4',
      opacity: 0.5,
    }),
  );
  s.append(
    svg(
      'text',
      { x: W / 2, y: H - 4, 'text-anchor': 'middle', 'font-size': 12, fill: 'currentColor' },
      lt('Attendance (%)'),
    ),
  );
  s.append(
    svg(
      'text',
      {
        x: 12,
        y: H / 2,
        'text-anchor': 'middle',
        'font-size': 12,
        fill: 'currentColor',
        transform: `rotate(-90 12 ${H / 2})`,
      },
      lt('Quiz result (%)'),
    ),
  );
  for (const st of students) {
    const worry = st.attPct < medX && st.quizPct < medY;
    const dot = svg('circle', {
      cx: x(st.attPct),
      cy: y(st.quizPct),
      r: 5,
      fill: worry ? 'var(--amber, #c77d00)' : 'var(--green, #2a7f62)',
      opacity: 0.85,
    });
    dot.append(svg('title', {}, `${st.name}: ${pct(st.attPct)} / ${pct(st.quizPct)}`));
    s.append(dot);
  }
  return s;
}

// A control chart: each class’s attendance with the normal range. A dot outside the range is worth asking about.
function controlChart(rows, centre) {
  const W = 560,
    H = 220,
    p = { l: 40, r: 10, t: 10, b: 24 };
  const xs = i => p.l + (rows.length < 2 ? 0 : (i / (rows.length - 1)) * (W - p.l - p.r));
  const y = v => H - p.b - (Math.max(0, Math.min(100, v)) / 100) * (H - p.t - p.b);
  const s = svg('svg', {
    class: 'chart',
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': lt('Attendance in each class with the normal range'),
  });
  const band = rows
    .map((r, i) => `${xs(i)},${y(r.ucl)}`)
    .concat(rows.map((r, i) => `${xs(i)},${y(r.lcl)}`).reverse())
    .join(' ');
  s.append(svg('polygon', { points: band, fill: 'currentColor', opacity: 0.08 }));
  s.append(
    svg('line', {
      x1: p.l,
      x2: W - p.r,
      y1: y(centre),
      y2: y(centre),
      stroke: 'currentColor',
      'stroke-dasharray': '4 4',
      opacity: 0.5,
    }),
  );
  [0, 50, 100].forEach(t =>
    s.append(
      svg(
        'text',
        { x: p.l - 6, y: y(t) + 4, 'text-anchor': 'end', 'font-size': 11, fill: 'currentColor' },
        String(t),
      ),
    ),
  );
  s.append(
    svg('polyline', {
      points: rows.map((r, i) => `${xs(i)},${y(r.pct)}`).join(' '),
      fill: 'none',
      stroke: 'var(--green, #2a7f62)',
      'stroke-width': 2,
    }),
  );
  rows.forEach((r, i) => {
    const dot = svg('circle', {
      cx: xs(i),
      cy: y(r.pct),
      r: r.signal ? 6 : 3.5,
      fill: r.signal ? 'var(--amber, #c77d00)' : 'var(--green, #2a7f62)',
    });
    dot.append(svg('title', {}, `${r.title}: ${pct(r.pct)}${r.signal ? ' — ' + r.signal : ''}`));
    s.append(dot);
  });
  return s;
}

// ---------- the screen ----------
export default async function cohortInsights({ root }) {
  const cohorts = await lookup('cohorts');
  if (!cohorts.length) {
    root.append(pageHead({ title: lt('Cohort insights') }), note(lt('There is no cohort yet.')));
    return;
  }
  const pick = h(
    'select',
    { class: 'select', 'aria-label': lt('Cohort') },
    cohorts.map(c => h('option', { value: c.value }, c.label)),
  );
  const panels = [];
  const add = p => {
    panels.push(p);
    return p.el;
  };
  const loadAll = () => panels.forEach(p => p.go(pick.value));
  pick.addEventListener('change', loadAll);

  // 1. Who to look at first
  const rescue = add(
    panel(
      lt('Who to look at first'),
      lt(
        'A score from what the system sees: runs of absence, falling attendance, falling quiz results and late arrivals. A higher score means a call is more urgent.',
      ),
      cohortGet('/api/v1/b5/learners/rescue-index'),
      (r, box) => {
        const rows = (r.rows || []).slice(0, 10);
        if (!rows.length)
          return box.append(note(lt('Nobody stands out. Attendance and results are steady.')));
        box.append(
          hbars(
            rows.map(x => ({ label: x.name, value: x.score })),
            { format: v => Math.round(v * 10) / 10 },
          ),
          grid(rows, [
            { label: lt('Student'), get: x => x.name },
            { label: lt('Absent in a row'), get: x => x.run },
            { label: lt('Attendance'), get: x => pct(x.rate) },
            { label: lt('Late'), get: x => pct(x.lateShare) },
            { label: lt('Why'), get: x => x.reasons },
          ]),
          button(lt('Write to students who need help'), { onclick: () => navigate('/admin/messaging') }),
        );
      },
    ),
  );

  // 2. Attendance and quiz results
  const quad = add(
    panel(
      lt('Do students who come do better?'),
      lt(
        'Each dot is a student. Dots in the lower left, below the middle of the cohort on both, are the ones to talk to.',
      ),
      cohortGet('/api/v1/b4/learners/quadrants'),
      (r, box) => {
        const st = r.students || [];
        if (!st.length) return box.append(note(lt('There is not enough attendance and quiz data yet.')));
        box.append(
          scatter(st, r.medianAttendance, r.medianQuiz),
          tiles([
            [lt('Middle attendance'), pct(r.medianAttendance)],
            [lt('Middle quiz result'), pct(r.medianQuiz)],
            [
              lt('Low on both'),
              st.filter(s => s.attPct < r.medianAttendance && s.quizPct < r.medianQuiz).length,
            ],
          ]),
        );
        const worry = st.filter(s => s.attPct < r.medianAttendance && s.quizPct < r.medianQuiz);
        if (worry.length)
          box.append(h('p', {}, lt('Low on both: {a}', { a: worry.map(s => s.name).join(', ') })));
      },
    ),
  );

  // 3. How many stay
  const keep = add(
    panel(
      lt('How many stay as the term goes on'),
      lt(
        'The share of the cohort in each class, in order. A steep fall early on means students leave before they settle.',
      ),
      cohortGet('/api/v1/b4/learners/retention-curve'),
      (r, box) => {
        const s = r.series || [];
        if (!s.length) return box.append(note(lt('Not enough classes yet.')));
        box.append(
          barChart(
            s.map(x => ({ label: `#${x.seq}`, value: x.pct ?? 0 })),
            { valueFormat: v => `${Math.round(v)}%` },
          ),
          tiles([
            [lt('Ever attended'), r.everAttended],
            [lt('Best class'), pct(r.peakPct)],
            [lt('Half have gone by class'), r.halfLifeClass ? `#${r.halfLifeClass}` : lt('Not yet')],
          ]),
        );
      },
    ),
  );

  // 4. Control chart
  const control = add(
    panel(
      lt('Was any class unusual?'),
      lt(
        'Attendance for each class. The shaded band is the normal range for this cohort. A large dot is a class outside it.',
      ),
      cohortGet('/api/v1/b5/learners/p-chart'),
      (r, box) => {
        const rows = r.rows || [];
        if (rows.length < 2) return box.append(note(lt('Not enough classes yet to draw this.')));
        box.append(
          controlChart(rows, r.centrePct),
          tiles([
            [lt('Usual attendance'), pct(r.centrePct)],
            [lt('Unusual classes'), r.signals],
          ]),
        );
        const odd = rows.filter(x => x.signal);
        if (odd.length)
          box.append(
            grid(odd, [
              { label: lt('Class'), get: x => x.title },
              { label: lt('Date'), get: x => when(x.at) },
              { label: lt('Attendance'), get: x => pct(x.pct) },
              { label: lt('Why unusual'), get: x => x.signal },
            ]),
          );
      },
    ),
  );

  // 5. Which hours work
  const heat = add(
    panel(
      lt('Which days and hours work best'),
      lt('Attendance by weekday and time of day. Faint cells have too few classes to trust.'),
      cohortGet('/api/v1/b4/learners/heatmap'),
      (r, box) => {
        const cells = r.cells || [];
        if (!cells.length) return box.append(note(lt('Not enough classes yet.')));
        const days = [...new Set(cells.map(c => c.weekday))],
          bands = [...new Set(cells.map(c => c.band))];
        const tone = v =>
          `color-mix(in srgb, var(--green, #2a7f62) ${Math.round(Math.max(0, Math.min(100, v)) * 0.8)}%, transparent)`;
        const table = h(
          'table',
          { class: 'table heat' },
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', {}),
              bands.map(b => h('th', { scope: 'col' }, b)),
            ),
          ),
          h(
            'tbody',
            {},
            days.map(d =>
              h(
                'tr',
                {},
                h('th', { scope: 'row' }, d),
                bands.map(b => {
                  const c = cells.find(x => x.weekday === d && x.band === b);
                  return h(
                    'td',
                    {
                      style: { background: c ? tone(c.ratePct) : 'none', opacity: c?.thin ? 0.55 : 1 },
                      title: c ? lt('{a} classes, {b} records', { a: c.classes, b: c.records }) : '',
                    },
                    c ? pct(c.ratePct) : '—',
                  );
                }),
              ),
            ),
          ),
        );
        box.append(
          h(
            'div',
            {
              class: 'table-wrap',
              tabindex: '0',
              role: 'region',
              'aria-label': lt('Attendance by weekday and time'),
            },
            table,
          ),
        );
      },
    ),
  );

  // 6. Arrival
  const late = add(
    panel(
      lt('How late do people arrive?'),
      '',
      cohortGet('/api/v1/b5/learners/lateness-histogram'),
      (r, box) => {
        if (!r.n) return box.append(note(lt('No arrivals recorded yet.')));
        box.append(
          hbars(
            (r.rows || []).map(x => ({ label: x.bucket, value: x.count })),
            { format: v => String(v) },
          ),
          tiles([
            [lt('Arrivals counted'), r.n],
            [lt('Average lateness'), r.meanMin != null ? lt('{a} min', { a: r.meanMin }) : '—'],
            [lt('9 in 10 arrive within'), r.p90Min != null ? lt('{a} min', { a: r.p90Min }) : '—'],
          ]),
        );
      },
    ),
  );

  // 7. Direction of travel
  const momentum = add(
    panel(
      lt('Who is improving and who is slipping'),
      lt('Recent attendance (weighting the latest classes most) against the whole term.'),
      cohortGet('/api/v1/b4/learners/momentum'),
      (r, box) => {
        const st = r.students || [];
        if (!st.length) return box.append(note(lt('Not enough classes yet.')));
        const up = st
          .filter(s => s.delta > 5)
          .sort((a, b) => b.delta - a.delta)
          .slice(0, 8);
        const down = st
          .filter(s => s.delta < -5)
          .sort((a, b) => a.delta - b.delta)
          .slice(0, 8);
        const cols = [
          { label: lt('Student'), get: x => x.name },
          { label: lt('Whole term'), get: x => pct(x.overallPct) },
          { label: lt('Lately'), get: x => pct(x.recentPct) },
          { label: lt('Change'), get: x => `${x.delta > 0 ? '+' : ''}${Math.round(x.delta)} pts` },
        ];
        box.append(
          h('h3', {}, lt('Slipping')),
          grid(down, cols, { emptyText: lt('Nobody is slipping.') }),
          h('h3', {}, lt('Improving')),
          grid(up, cols, { emptyText: lt('Nobody has improved sharply.') }),
        );
      },
    ),
  );

  // 8. Watch lists
  const WATCH = [
    [
      'silent',
      lt('Present but silent'),
      lt('Students who attend but take no part.'),
      '/api/v1/b4/learners/silent',
      [
        ['name', lt('Student')],
        ['attended', lt('Classes attended')],
        ['interactions', lt('Interactions')],
      ],
    ],
    [
      'absent',
      lt('Long absence'),
      lt('Students absent for several classes in a row.'),
      '/api/v1/b5/learners/absence-runs',
      [
        ['name', lt('Student')],
        ['current', lt('Right now')],
        ['longest', lt('Longest')],
        ['absent', lt('Total absent')],
        ['flag', lt('Note')],
      ],
    ],
    [
      'dropout',
      lt('Stopped early'),
      lt('Came at the start, then stopped.'),
      '/api/v1/b5/learners/early-dropout',
      [
        ['name', lt('Student')],
        ['firstK', lt('At the start')],
        ['later', lt('Since')],
        ['class', lt('Last class')],
        ['kind', lt('Kind')],
      ],
    ],
    [
      'back',
      lt('Coming back'),
      lt('Students who had a long gap and returned, or have not.'),
      '/api/v1/b4/learners/comebacks',
      [
        ['name', lt('Student')],
        ['kind', lt('Status')],
        ['absentRun', lt('Absent in a row')],
        ['returnedOn', lt('Returned on')],
      ],
    ],
    [
      'late',
      lt('Late again and again'),
      lt('Runs of late arrivals.'),
      '/api/v1/b5/learners/late-streaks',
      [
        ['name', lt('Student')],
        ['current', lt('Now')],
        ['longest', lt('Longest')],
        ['lates', lt('Times late')],
        ['flag', lt('Note')],
      ],
    ],
    [
      'quizgap',
      lt('Skipped a quiz'),
      lt('Came to class but did not hand in the quiz.'),
      '/api/v1/b5/learners/quiz-gap',
      [
        ['quiz', lt('Quiz')],
        ['attended', lt('Attended')],
        ['submitted', lt('Handed in')],
        ['skipped', lt('Skipped')],
        ['names', lt('Who')],
      ],
    ],
    [
      'excused',
      lt('Many excuses'),
      lt('Most absences excused.'),
      '/api/v1/b5/learners/excused-share',
      [
        ['name', lt('Student')],
        ['excused', lt('Excused')],
        ['total', lt('Recorded')],
        ['pct', lt('Excused share')],
        ['flag', lt('Note')],
      ],
    ],
    [
      'leavers',
      lt('Leave early'),
      lt('Students who often leave before the end.'),
      '/api/v1/b5/learners/early-leavers',
      [
        ['name', lt('Student')],
        ['times', lt('Times')],
        ['avgMin', lt('Usually minutes early')],
        ['maxMin', lt('Worst')],
      ],
    ],
    [
      'outliers',
      lt('Unusual quiz results'),
      lt('Far above or far below the class.'),
      '/api/v1/b5/learners/quiz-outliers',
      [
        ['quiz', lt('Quiz')],
        ['name', lt('Student')],
        ['pct', lt('Score')],
        ['z', lt('How far from the class')],
        ['dir', lt('Direction')],
      ],
    ],
  ];
  const watchBody = h('div', { class: 'stack' });
  let watchActive = WATCH[0][0];
  const watchTabs = tabs(
    WATCH.map(w => ({ id: w[0], label: w[1] })),
    {
      selected: watchActive,
      label: lt('Watch lists'),
      idPrefix: 'wl',
      onselect: id => {
        watchActive = id;
        drawWatch();
      },
    },
  );
  const drawWatch = async () => {
    const w = WATCH.find(x => x[0] === watchActive);
    watchBody.replaceChildren(note(w[2]), h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
    try {
      const r = await cohortGet(w[3])(pick.value);
      const rows = r.rows || r.students || [];
      watchBody.replaceChildren(
        note(w[2]),
        rows.length
          ? grid(
              rows,
              w[4].map(([k, label]) => ({
                label,
                get: x => (typeof x[k] === 'number' && /pct|share|rate/i.test(k) ? pct(x[k]) : list(x[k])),
              })),
            )
          : note(lt('Nobody is on this list.')),
      );
    } catch (e) {
      watchBody.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  };
  const watch = {
    el: card(lt('Watch lists'), h('div', { class: 'stack' }, watchTabs.el, watchBody)),
    go: drawWatch,
  };
  panels.push(watch);

  root.append(
    pageHead({
      title: lt('Cohort insights'),
      lede: lt('One cohort at a time: who needs help, who is slipping, and which hours work.'),
      actions: h('label', { class: 'field inline' }, h('span', { class: 'field-label' }, lt('Cohort')), pick),
    }),
    h(
      'div',
      { class: 'stack' },
      rescue,
      quad,
      keep,
      control,
      heat,
      late,
      momentum,
      watch.el,
      h(
        'p',
        { class: 'hint' },
        lt('More analyses are in the Report library, under “Student patterns”.'),
        ' ',
        button(lt('Open the Report library'), { small: true, onclick: () => navigate('/report-library') }),
      ),
    ),
  );
  loadAll();
}
