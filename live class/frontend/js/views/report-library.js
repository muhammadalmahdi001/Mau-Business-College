// Report library: every report the college can run, found by who needs it. Pick an audience, open a report, answer its
// questions (which group? which dates?), and read the answer. Any table can be copied to a spreadsheet.
import { h } from '../core/dom.js';
import { pageHead, card } from '../ui/misc.js';
import { tabs } from '../ui/tabs.js';
import { lt } from '../learn/i18n.js';
import { GROUPS, REPORTS } from '../tools/report-catalog.js';
import { reportPanel } from '../tools/reports.js';

const mine = (role, g) => {
  // Trainers see teaching and quality reports; administrators and auditors see everything.
  if (role === 'trainer') return ['registry', 'trainers', 'quality', 'cohort', 'live'].includes(g);
  return true;
};

export default async function reportLibrary({ root, params, me }) {
  const role = me?.role || 'trainer';
  const groups = Object.entries(GROUPS).filter(([g]) => mine(role, g));
  let active = groups.find(([g]) => g === params?.group)?.[0] || groups[0][0];
  let term = '';
  const panel = h('div', { class: 'stack', role: 'tabpanel' });
  const search = h('input', {
    class: 'input',
    type: 'search',
    placeholder: lt('Find a report'),
    'aria-label': lt('Find a report'),
  });
  const strip = tabs(
    groups.map(([id, g]) => ({
      id,
      label: lt(g.title),
      count: REPORTS.filter(r => r.group === id).length || undefined,
    })),
    {
      selected: active,
      label: lt('Who the report is for'),
      idPrefix: 'rl',
      onselect: id => {
        active = id;
        term = '';
        search.value = '';
        draw();
      },
    },
  );
  Object.entries(strip.panelAttrs || {}).forEach(([k, v]) => panel.setAttribute(k, v));

  function draw() {
    const g = GROUPS[active];
    const q = term.toLowerCase();
    const list = REPORTS.filter(
      r =>
        (q ? true : r.group === active) &&
        (!q || `${r.title} ${r.why}`.toLowerCase().includes(q)) &&
        mine(role, r.group),
    );
    panel.replaceChildren(
      q
        ? h(
            'p',
            { class: 'muted', role: 'status' },
            lt('{a} reports match “{b}”.', { a: list.length, b: term }),
          )
        : h('p', {}, lt(g.lede)),
      ...list.map(r => {
        const d = h(
          'details',
          { class: 'check report' },
          h('summary', {}, h('span', { class: 'check-title' }, lt(r.title))),
          h('p', { class: 'muted' }, lt(r.why)),
        );
        let built = false;
        d.addEventListener('toggle', () => {
          if (d.open && !built) {
            built = true;
            d.append(
              reportPanel({
                ...r,
                cols: r.cols.map(c => ({ key: c.key, label: lt(c.label) })),
                fields: r.fields.map(f => ({ ...f, label: lt(f.label) })),
                downloads: r.downloads.map(x => ({ ...x, label: lt(x.label) })),
              }),
            );
          }
        });
        return d;
      }),
      list.length ? null : h('p', { class: 'muted' }, lt('No report matches. Try a shorter word.')),
    );
  }
  let t;
  search.addEventListener('input', () => {
    clearTimeout(t);
    t = setTimeout(() => {
      term = search.value.trim();
      draw();
    }, 150);
  });

  root.append(
    pageHead({
      title: lt('Report library'),
      lede: lt('Choose who the report is for, open it, answer the questions, and read the answer.'),
    }),
    search,
    strip.el,
    panel,
  );
  draw();
}
