// Reports: measured figures for classes in a date range, per class table, CSV export and recording inventory.
import { h, mount, download } from '../core/dom.js';
import { api, qstr } from '../core/api.js';
import { fmtDateTime, fmtNum, fmtMinutes, toLocalInput } from '../core/format.js';
import { pageHead, card, stat } from '../ui/misc.js';
import { dataTable } from '../ui/table.js';
import { textField, selectField } from '../ui/field.js';
import { actionButton, button } from '../ui/button.js';
import { statusChip } from '../ui/chip.js';
import { hbars, barChart } from '../ui/charts.js';
import { loading, errorBox } from '../ui/empty.js';
import { banner } from '../ui/banner.js';

import { lt } from '../learn/i18n.js';
export default async function reports({ root }) {
  const cohorts = (await api.get('/api/v1/cohorts')).cohorts;
  const from = textField(lt('From'), { type: 'date' }),
    to = textField(lt('To'), { type: 'date' });
  const cohort = selectField(
    lt('Cohort'),
    [
      { value: '', label: lt('All cohorts') },
      ...cohorts.map(c => ({ value: c.cohortId, label: c.cohortId })),
    ],
    {},
  );
  const body = h('div', { class: 'stack' }, loading());
  const filters = () => ({
    from: from.value() || undefined,
    to: to.value() ? to.value() + 'T23:59:59' : undefined,
    cohort: cohort.value() || undefined,
  });

  root.append(
    pageHead({
      title: lt('Reports'),
      lede: lt('Figures measured by the system. Nothing here is a grade.'),
      actions: [
        actionButton(
          'Download classes (CSV)',
          async () =>
            download(
              'classes.csv',
              await api.text('/api/v1/reports/sessions.csv' + qstr(filters())),
              'text/csv',
            ),
          { icon: 'download' },
        ),
      ],
    }),
    h('div', { class: 'form-grid' }, from.el, to.el, cohort.el),
    h(
      'div',
      { style: { marginBottom: '16px' } },
      button(lt('Update the report'), { kind: 'primary', icon: 'refresh', onclick: load }),
    ),
    body,
  );

  async function load() {
    mount(body, loading());
    try {
      const f = qstr(filters());
      const [an, ss, rc] = await Promise.all([
        api.get('/api/v1/reports/analytics' + f),
        api.get('/api/v1/reports/sessions' + f),
        api.get('/api/v1/reports/recordings' + f),
      ]);
      const byStatus = {};
      for (const r of ss.rows) byStatus[r.status] = (byStatus[r.status] || 0) + 1;
      const att = {};
      for (const r of ss.rows)
        for (const [k, v] of Object.entries(r.attendance || {}))
          att[k] = (att[k] || 0) + (typeof v === 'number' ? v : 0);
      mount(
        body,
        banner(
          'info',
          'Measured ' + fmtDateTime(an.generatedAt),
          lt('Time zone {a}. {b}', {
            a: an.tz,
            b: an.personalData ? '' : 'No personal data in these figures.',
          }),
        ),
        h(
          'div',
          { class: 'stats' },
          stat(lt('Classes'), an.sessions),
          stat(lt('Ended'), an.ended),
          stat(lt('Average admitted'), an.avgAdmitted),
          stat(lt('Recordings'), rc.recordings.length),
        ),
        h(
          'div',
          { class: 'split' },
          card(
            lt('Classes by status'),
            hbars(Object.entries(byStatus).map(([label, value]) => ({ label, value }))),
          ),
          card(
            lt('Attendance results'),
            Object.keys(att).length
              ? hbars(Object.entries(att).map(([label, value]) => ({ label, value })))
              : h('p', { class: 'muted' }, lt('No attendance has been finalised yet.')),
          ),
        ),
        card(
          lt('Every class'),
          dataTable({
            caption: lt('Classes'),
            rows: ss.rows,
            initialSort: { key: 'plannedStart', dir: 'desc' },
            emptyTitle: lt('No classes in this range'),
            columns: [
              {
                key: 'title',
                label: lt('Class'),
                render: r => h('a', { href: `#/classes/${r.sessionId}/summary` }, r.title),
              },
              { key: 'plannedStart', label: lt('When'), render: r => fmtDateTime(r.plannedStart) },
              { key: 'status', label: lt('Status'), render: r => statusChip(r.status) },
              { key: 'admitted', label: lt('Admitted'), num: true },
              { key: 'polls', label: lt('Polls'), num: true },
              { key: 'chatMessages', label: lt('Chat'), num: true },
              { key: 'recordings', label: lt('Recordings'), num: true },
            ],
          }).el,
        ),
        card(
          lt('Recordings'),
          dataTable({
            caption: lt('Recordings'),
            rows: rc.recordings,
            emptyTitle: lt('No recordings'),
            columns: [
              { key: 'sessionId', label: lt('Class') },
              { key: 'state', label: lt('State'), render: r => statusChip(r.state) },
              {
                key: 'durationMs',
                label: lt('Length'),
                render: r => fmtMinutes((r.durationMs || 0) / 60000),
              },
              { key: 'startedAt', label: lt('Started'), render: r => fmtDateTime(r.startedAt) },
            ],
          }).el,
        ),
      );
    } catch (e) {
      mount(body, errorBox(e, load));
    }
  }
  await load();
}
