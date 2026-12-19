// Pieces for the report library: pickers for cohort, class, student and quiz, a question form for one report,
// a result table that copies to a spreadsheet, and the downloads that go with a report.
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { toast } from '../ui/toast.js';
import { button, actionButton } from '../ui/button.js';
import { lt } from '../learn/i18n.js';
import { grid, lookup, facts, when, download } from './kit.js';

const cache = new Map();
const once = (key, make) => {
  if (!cache.has(key))
    cache.set(
      key,
      make().catch(() => []),
    );
  return cache.get(key);
};
export const forgetLookups = () => cache.clear();

// Quizzes have no list of their own: they belong to classes, so list each class's quizzes.
async function quizzes() {
  const sessions = (await lookup('sessions')).slice(0, 30);
  const lists = await Promise.all(
    sessions.map(s =>
      api
        .get(`/api/v1/sessions/${s.value}/quizzes`)
        .then(r =>
          (r.quizzes || r.items || []).map(q => ({ value: q.id, label: `${s.label} — ${q.title || q.id}` })),
        )
        .catch(() => []),
    ),
  );
  return lists.flat();
}
export const options = kind =>
  ({
    cohort: () => once('cohorts', () => lookup('cohorts')),
    session: () => once('sessions', () => lookup('sessions')),
    student: () => once('students', () => lookup('students')),
    quiz: () => once('quizzes', quizzes),
  })[kind]?.() ?? Promise.resolve([]);

const NOUN = { cohort: lt('a group'), session: lt('a class'), student: lt('a student'), quiz: lt('a quiz') };

// One input for one question. Returns { el, value() } where value() is a string or '' when left empty.
const PICK = { cohort: lt('Group'), session: lt('Class'), student: lt('Student'), quiz: lt('Quiz') };
export function question(f) {
  if (PICK[f.kind] && /\bid$/i.test(f.label)) f = { ...f, label: PICK[f.kind] };
  const label = h(
    'span',
    { class: 'field-label' },
    f.label,
    f.required ? '' : h('span', { class: 'hint' }, ' ', lt('(optional)')),
  );
  let input;
  if (['cohort', 'session', 'student', 'quiz'].includes(f.kind)) {
    input = h(
      'select',
      { class: 'select', 'aria-label': f.label },
      h('option', { value: '' }, lt('Choose {a}', { a: NOUN[f.kind] })),
    );
    options(f.kind).then(items => {
      items.forEach(i => input.append(h('option', { value: i.value }, i.label)));
      if (!items.length)
        input.append(h('option', { value: '', disabled: true }, lt('Nothing to choose yet')));
    });
  } else if (f.kind === 'date') input = h('input', { class: 'input', type: 'date', 'aria-label': f.label });
  else if (f.kind === 'month') input = h('input', { class: 'input', type: 'month', 'aria-label': f.label });
  else if (f.kind === 'number')
    input = h('input', {
      class: 'input',
      type: 'number',
      value: f.value ?? '',
      step: 'any',
      'aria-label': f.label,
    });
  else input = h('input', { class: 'input', type: 'text', value: f.value ?? '', 'aria-label': f.label });
  return {
    el: h('label', { class: 'field' }, label, input),
    input,
    value: () => input.value.trim(),
    field: f,
  };
}

// A cell, in plain words: lists are joined, yes/no for booleans, dates for timestamps.
export function cell(key, v) {
  if (v == null || v === '') return '—';
  if (Array.isArray(v))
    return v.map(x => (typeof x === 'object' ? Object.values(x).join(' ') : x)).join(', ');
  if (typeof v === 'boolean') return v ? lt('Yes') : lt('No');
  if (typeof v === 'object') return JSON.stringify(v);
  if (typeof v === 'number' && v > 1e11 && /(^|[a-z])(at|date|time|ts|seen|placed|on)$/i.test(key))
    return when(v);
  return String(v);
}

export function resultTable(rows, columns, { limit = 200 } = {}) {
  const cols = columns?.length
    ? columns
    : Object.keys(rows[0] || {})
        .filter(k => typeof rows[0][k] !== 'object')
        .map(k => ({ key: k, label: k }));
  return grid(
    rows.slice(0, limit),
    cols.map(c => ({ label: c.label, get: r => cell(c.key, r[c.key]) })),
  );
}

// Turn rows into a spreadsheet the person can open in Excel.
export function toCsv(rows, columns) {
  const cols = columns?.length ? columns : Object.keys(rows[0] || {}).map(k => ({ key: k, label: k }));
  const esc = v => {
    let s = cell('', v).replace(/\r?\n/g, ' ');
    if (/^[=+\-@]/.test(s)) s = "'" + s; // a cell that starts like a formula is written as text
    return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [
    cols.map(c => esc(c.label)).join(','),
    ...rows.map(r => cols.map(c => esc(r[c.key])).join(',')),
  ].join('\n');
}
export const saveCsv = (name, rows, columns) => {
  const blob = new Blob(['\ufeff' + toCsv(rows, columns)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

// The query string for a report: only the questions that were answered.
export function queryOf(qs) {
  const p = new URLSearchParams();
  for (const q of qs) {
    const v = q.value();
    if (v !== '') p.set(q.field.name, q.field.kind === 'month' ? v : v);
  }
  return p.toString();
}
export const missing = qs =>
  qs.filter(q => q.field.required && q.value() === '' && q.field.value == null).map(q => q.field.label);

// One report: its questions, a Run button, the answer, and downloads.
export function reportPanel(rep) {
  const qs = rep.fields.map(question);
  const out = h('div', { class: 'stack' });
  const run = async () => {
    const lack = missing(qs);
    if (lack.length) {
      out.replaceChildren(
        h('p', { class: 'hint', role: 'alert' }, lt('Please fill in: {a}.', { a: lack.join(', ') })),
      );
      return;
    }
    out.replaceChildren(h('p', { class: 'muted', role: 'status' }, lt('Working…')));
    try {
      const res = await api.get(rep.path + (qs.length ? '?' + queryOf(qs) : ''));
      const rows = res.rows || res.items || (Array.isArray(res) ? res : null);
      const extras = [];
      if (res.summary) extras.push(h('p', {}, res.summary));
      if (rows) {
        extras.push(
          rows.length
            ? h('p', { class: 'muted', role: 'status' }, lt('{a} rows.', { a: rows.length }))
            : null,
        );
        extras.push(
          rows.length
            ? resultTable(rows, rep.cols)
            : h('p', { class: 'muted' }, lt('Nothing to report for these choices.')),
        );
        if (rows.length > 200)
          extras.push(
            h(
              'p',
              { class: 'hint' },
              lt('Showing the first 200 of {a}. Use “Copy to a spreadsheet” for all of them.', {
                a: rows.length,
              }),
            ),
          );
        if (rows.length)
          extras.push(
            button(lt('Copy to a spreadsheet'), {
              small: true,
              onclick: () => saveCsv(rep.path.split('/').pop() + '.csv', rows, rep.cols),
            }),
          );
      } else {
        const flat = res.result && typeof res.result === 'object' ? res.result : res;
        extras.push(facts(flat));
      }
      out.replaceChildren(...extras.filter(Boolean));
    } catch (e) {
      out.replaceChildren(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
      toast(e.plain || e.message, { tone: 'error' });
    }
  };
  const downloads = (rep.downloads || []).map(d =>
    actionButton(
      d.label,
      async () => {
        const lack = missing(qs);
        if (lack.length) {
          toast(lt('Please fill in: {a}.', { a: lack.join(', ') }), { tone: 'error' });
          return;
        }
        const blob = await api.req('GET', d.path + (qs.length ? '?' + queryOf(qs) : ''), null, {
          blob: true,
        });
        const url = URL.createObjectURL(blob);
        const a = h('a', { href: url, download: d.file });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      },
      { small: true, icon: 'download' },
    ),
  );
  return h(
    'div',
    { class: 'stack' },
    qs.length
      ? h(
          'div',
          { class: 'grid-2' },
          qs.map(q => q.el),
        )
      : null,
    h(
      'div',
      { class: 'row-actions' },
      actionButton(lt('Show the report'), run, { kind: 'primary' }),
      ...downloads,
    ),
    out,
  );
}
export { download };
