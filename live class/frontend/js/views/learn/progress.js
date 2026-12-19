// My progress: the attendance calendar, trend, punctuality, the weekday pattern and a "what if" calculator that
// answers "can I still qualify if I miss a class?" using the college's required percentage.
import { h, mount, download } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api } from '../../core/api.js';
import { fmtDate } from '../../core/format.js';
import { card, pageHead } from '../../ui/misc.js';
import { statusChip } from '../../ui/chip.js';
import { loading, errorBox, empty } from '../../ui/empty.js';
import { banner } from '../../ui/banner.js';
import { actionButton } from '../../ui/button.js';
import { segmented } from '../../ui/field.js';
import { barChart, sparkline, hbars } from '../../ui/charts.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';
import { ZONE, metric, ring, pctText, toneChip } from '../../learn/common.js';
import {
  buildHeat,
  monthLabelsFor,
  monthlyRates,
  rollingRate,
  trendWord,
  lateSummary,
} from '../../learn/lib/heatmap.js';
import { explain, projection, scenarios, missBudget } from '../../learn/lib/eligibility.js';
import { WEEKDAYS, fmtDayLabel } from '../../learn/lib/time.js';

const STATUS_WORD = {
  present: 'Present',
  late: 'Late',
  left_early: 'Left early',
  absent: 'Absent',
  excused: 'Excused',
};

function heatmap(perClass, onPick) {
  const rows = buildHeat(perClass, { weeks: 14, zone: ZONE });
  const months = monthLabelsFor(rows, ZONE);
  const grid = h('div', {
    class: 'heat',
    role: 'grid',
    'aria-label': lt('Attendance calendar, last 14 weeks'),
  });
  grid.append(
    h(
      'div',
      { class: 'heat-days', 'aria-hidden': 'true' },
      ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => h('span', {}, d)),
    ),
  );
  rows.forEach((row, i) => {
    const col = h(
      'div',
      { class: 'heat-week', role: 'row' },
      h('span', { class: 'heat-month', 'aria-hidden': 'true' }, months[i]),
    );
    for (const c of row) {
      const word = c.status
        ? lt(STATUS_WORD[c.status] || c.status)
        : c.future
          ? lt('Upcoming')
          : lt('No class');
      const cell = h('button', {
        type: 'button',
        role: 'gridcell',
        class: ['heat-cell', c.status && 'is-' + c.status, c.future && 'is-future'],
        title: `${fmtDayLabel(c.ts, ZONE)}: ${word}${c.title ? ' · ' + c.title : ''}`,
        'aria-label': `${fmtDayLabel(c.ts, ZONE)}: ${word}`,
        onclick: () => onPick(c),
      });
      col.append(cell);
    }
    grid.append(col);
  });
  return grid;
}

function legend() {
  return h(
    'div',
    { class: 'heat-legend' },
    [
      ['present', 'Present'],
      ['late', 'Late'],
      ['left_early', 'Left early'],
      ['excused', 'Excused'],
      ['absent', 'Absent'],
    ].map(([k, w]) => h('span', {}, h('i', { class: 'heat-cell is-' + k }), lt(w))),
  );
}

function whatIf(c) {
  const s = { attended: c.attended, counted: c.counted, remaining: c.remaining, minPct: c.minPct };
  if (!c.remaining)
    return h(
      'p',
      { class: 'muted' },
      lt('There are no more classes scheduled for this cohort, so there is nothing to plan.'),
    );
  const out = h('div', { class: 'whatif-out', 'aria-live': 'polite' });
  const slider = h('input', {
    type: 'range',
    min: 0,
    max: c.remaining,
    value: c.remaining,
    step: 1,
    id: 'whatif',
    'aria-describedby': 'whatif-help',
  });
  const label = h(
    'label',
    { for: 'whatif' },
    lt('Of the {n} classes still to come, I will attend:', { n: c.remaining }),
  );
  const paint = () => {
    const n = +slider.value;
    const p = projection(s, n);
    const e = explain({ ...s, pct: p.pct });
    mount(
      out,
      h(
        'div',
        { class: 'whatif-result' },
        h('div', { class: 'whatif-big' }, pctText(p.pct)),
        h(
          'div',
          {},
          h(
            'div',
            { class: ['chip', toneChip(p.meets ? 'covered' : 'problem')] },
            icon(p.meets ? 'check' : 'alert', { size: 15 }),
            p.meets
              ? lt('Meets the {min}% requirement', { min: s.minPct })
              : lt('Below the {min}% requirement', { min: s.minPct }),
          ),
          h(
            'p',
            { class: 'small' },
            lt('Attending {n} of {r} gives {a} of {t} classes.', {
              n,
              r: s.remaining,
              a: p.attendedAll,
              t: p.total,
            }),
          ),
        ),
      ),
      n === s.remaining
        ? null
        : h(
            'p',
            { class: 'small muted' },
            e.tone === 'problem'
              ? lt('Missing {m} would leave you short.', { m: s.remaining - n })
              : lt('You could miss {m} and still qualify.', { m: s.remaining - n }),
          ),
    );
  };
  slider.addEventListener('input', paint);
  paint();
  const budget = missBudget(s);
  return h(
    'div',
    { class: 'stack' },
    h(
      'div',
      { class: 'whatif' },
      label,
      slider,
      h(
        'p',
        { id: 'whatif-help', class: 'hint' },
        lt('Slide to try different outcomes. Nothing here changes your record.'),
      ),
    ),
    out,
    h(
      'details',
      { class: 'whatif-table' },
      h('summary', {}, lt('See every outcome')),
      h(
        'table',
        { class: 'table' },
        h('caption', { class: 'sr-only' }, lt('Every possible outcome')),
        h(
          'thead',
          {},
          h(
            'tr',
            {},
            [lt('Classes missed'), lt('Final attendance'), lt('Result')].map(x =>
              h('th', { scope: 'col' }, x),
            ),
          ),
        ),
        h(
          'tbody',
          {},
          scenarios(s).map(r =>
            h(
              'tr',
              {},
              h('td', {}, r.missed),
              h('td', {}, pctText(r.pct)),
              h('td', {}, r.meets ? lt('Qualifies') : lt('Short')),
            ),
          ),
        ),
      ),
    ),
    budget < 0
      ? banner(
          'problem',
          lt('You cannot reach {min}% any more', { min: s.minPct }),
          lt('Speak to your trainer about makeup options as soon as you can.'),
          h('a', { class: 'btn btn-secondary btn-small', href: '#/attendance' }, lt('Raise a concern')),
        )
      : null,
  );
}

function certificateBlock(c) {
  const eligible = c.pct !== null && c.pct >= 75 && c.counted >= 1;
  if (!eligible)
    return h(
      'p',
      { class: 'muted' },
      lt('A certificate of attendance is available once your attendance is at least 75%.'),
    );
  return h(
    'div',
    { class: 'row wrap' },
    actionButton(
      lt('Get my certificate'),
      async () => {
        const cert = await api.post('/api/v1/b3/certificate', { cohortId: c.cohortId });
        window.open(cert.printUrl, '_blank', 'noopener');
        toast(lt('Your certificate opened in a new tab. You can print or save it as a PDF.'), {
          tone: 'success',
        });
      },
      { kind: 'secondary', icon: 'award' },
    ),
    h('span', { class: 'small muted' }, lt('It carries a code anyone can check against the college.')),
  );
}

function cohortPanel(c) {
  const info = explain(c);
  const detail = h(
    'div',
    { class: 'heat-detail', 'aria-live': 'polite' },
    lt('Select a day to see the class.'),
  );
  const pick = cell => {
    mount(
      detail,
      cell.status
        ? [
            h('strong', {}, cell.title || lt('Class')),
            ' · ',
            fmtDayLabel(cell.ts, ZONE),
            ' · ',
            statusChip(cell.status),
            cell.lateMin ? ` · ${lt('arrived {m} min after the start', { m: cell.lateMin })}` : '',
          ]
        : [
            fmtDayLabel(cell.ts, ZONE),
            ' · ',
            cell.future ? lt('No class booked.') : lt('No class this day.'),
          ],
    );
  };
  const roll = rollingRate(c.perClass, 4);
  const trend = trendWord(roll);
  const late = lateSummary(c.perClass);
  const monthly = monthlyRates(c.perClass, ZONE);
  const days = c.weekdays.filter(d => d.counted).map(d => ({ label: d.day, value: d.pct }));
  return h(
    'div',
    { class: 'stack' },
    h(
      'div',
      { class: 'metrics' },
      h(
        'div',
        { class: 'metric metric-ring' },
        ring(c.pct ?? 0, { size: 84, label: lt('Attendance {p} percent', { p: c.pct ?? 0 }) }),
        h(
          'div',
          {},
          h('div', { class: 'metric-value' }, pctText(c.pct)),
          h('div', { class: 'metric-label' }, lt('Attendance')),
          h('div', { class: 'metric-hint' }, lt('Required {m}%', { m: c.minPct })),
        ),
      ),
      metric(lt('Longest streak'), c.streak.longest, {
        iconName: 'flame',
        hint: lt('Current: {n}', { n: c.streak.current }),
      }),
      metric(lt('On time'), pctText(late.onTimeShare), {
        iconName: 'clock',
        hint:
          late.average === null
            ? lt('No arrivals recorded yet')
            : lt('Average arrival {m} min after start', { m: late.average }),
      }),
      metric(lt('Trend'), trend.word, { iconName: 'trending', tone: trend.tone }),
    ),
    banner(
      info.tone === 'problem'
        ? 'problem'
        : info.tone === 'covered'
          ? 'covered'
          : info.tone === 'waiting'
            ? 'waiting'
            : 'info',
      info.headline,
      info.detail,
    ),
    card(
      lt('Attendance calendar'),
      h('div', { class: 'stack-sm' }, heatmap(c.perClass, pick), legend(), detail),
    ),
    card(lt('What if I miss a class?'), whatIf(c)),
    h(
      'div',
      { class: 'grid-2' },
      card(
        lt('By month'),
        monthly.length
          ? barChart(
              monthly.map(m => ({ label: m.key.slice(5), value: m.pct })),
              { valueFormat: v => v + '%', height: 160 },
            )
          : h('p', { class: 'muted' }, lt('Not enough classes yet.')),
      ),
      card(
        lt('Recent rate'),
        roll.length > 1
          ? h(
              'div',
              { class: 'stack-sm' },
              sparkline(
                roll.map(r => r.pct),
                { width: 280, height: 56 },
              ),
              h('p', { class: 'small muted' }, lt('Your attendance over each run of four classes.')),
            )
          : h('p', { class: 'muted' }, lt('Needs at least two classes.')),
      ),
    ),
    card(
      lt('Which days you attend most'),
      days.length
        ? hbars(days, { format: v => v + '%', max: 100 })
        : h('p', { class: 'muted' }, lt('Not enough classes yet.')),
    ),
    card(
      lt('Every class'),
      c.perClass.length
        ? h(
            'div',
            { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Table, scrolls sideways' },
            h(
              'table',
              { class: 'table' },
              h(
                'thead',
                {},
                h(
                  'tr',
                  {},
                  [lt('Date'), lt('Class'), lt('Result'), lt('Time in class'), lt('Concern')].map(x =>
                    h('th', { scope: 'col' }, x),
                  ),
                ),
              ),
              h(
                'tbody',
                {},
                [...c.perClass]
                  .reverse()
                  .map(p =>
                    h(
                      'tr',
                      {},
                      h('td', { class: 'nowrap' }, fmtDate(p.date)),
                      h('td', {}, p.title),
                      h('td', {}, statusChip(p.status)),
                      h('td', {}, lt('{m} min', { m: p.attendedMin })),
                      h('td', {}, p.concern ? statusChip(p.concern) : '—'),
                    ),
                  ),
              ),
            ),
          )
        : empty({
            icon: 'clipboard',
            title: lt('No classes counted yet'),
            text: lt('Your list starts with your first live class.'),
          }),
      {
        actions: c.perClass.length
          ? actionButton(
              lt('Download CSV'),
              async () => {
                const rows = [
                  ['date', 'class', 'result', 'minutes', 'arrived_min_after_start'],
                  ...c.perClass.map(p => [
                    new Date(p.date).toISOString().slice(0, 10),
                    p.title,
                    p.status,
                    p.attendedMin,
                    p.lateMin ?? '',
                  ]),
                ];
                download(
                  'my-attendance.csv',
                  rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n'),
                  'text/csv',
                );
              },
              { kind: 'tertiary', small: true, icon: 'download' },
            )
          : null,
      },
    ),
    card(lt('Certificate of attendance'), certificateBlock(c)),
  );
}

export default async function progressView({ root, scope }) {
  const body = h('div', { class: 'stack' }, loading());
  root.append(
    pageHead({
      title: lt('My progress'),
      lede: lt('Your attendance, what it means for you, and what you can still do about it.'),
    }),
    body,
  );
  try {
    const data = await api.get('/api/v1/learner/progress');
    if (!data.cohorts.length)
      return mount(
        body,
        empty({
          icon: 'chart',
          title: lt('You are not in a cohort yet'),
          text: lt('Your college adds you to a cohort. Then your attendance appears here.'),
        }),
      );
    const panel = h('div', {});
    const show = id => mount(panel, cohortPanel(data.cohorts.find(c => c.cohortId === id)));
    show(data.cohorts[0].cohortId);
    mount(
      body,
      data.cohorts.length > 1
        ? h(
            'div',
            { class: 'toolbar' },
            segmented(
              data.cohorts.map(c => ({ value: c.cohortId, label: c.unit || c.cohortId })),
              { value: data.cohorts[0].cohortId, label: lt('Cohort'), onchange: show },
            ).el,
          )
        : null,
      panel,
    );
  } catch (e) {
    mount(
      body,
      errorBox(e, () => location.reload()),
    );
  }
  void scope;
}
