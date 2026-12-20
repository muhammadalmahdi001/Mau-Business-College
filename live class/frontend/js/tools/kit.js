// Small building blocks shared by the teaching and insight screens. Every screen is written by hand for its tool;
// this file only holds plain pieces (a labelled number box, a result table, a download button, a readable key/value list).
import { h, clear } from '../core/dom.js';
import { api } from '../core/api.js';
import { toast } from '../ui/toast.js';
import { actionButton } from '../ui/button.js';
import { empty } from '../ui/empty.js';
import { lt } from '../learn/i18n.js';

export const num = (label, { value = '', min, max, step = 1, hint } = {}) => {
  const input = h('input', { class: 'input', type: 'number', value, min, max, step, inputmode: 'numeric' });
  const el = h(
    'label',
    { class: 'field' },
    h('span', { class: 'field-label' }, label),
    input,
    hint ? h('span', { class: 'field-hint' }, hint) : null,
  );
  return { el, input, value: () => (input.value === '' ? undefined : Number(input.value)) };
};
export const timeBox = (label, value) => {
  const input = h('input', { class: 'input', type: 'time', value });
  return {
    el: h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input),
    value: () => input.value,
  };
};
export const names = list =>
  (Array.isArray(list) ? list : [])
    .map(x => (typeof x === 'string' ? x : x?.name || x?.displayName || x?.userId || ''))
    .filter(Boolean);
export const pct = v =>
  v == null || Number.isNaN(Number(v))
    ? '—'
    : `${Math.round(Number(v) * (Number(v) <= 1 && Number(v) > 0 && !Number.isInteger(Number(v)) ? 100 : 1))}%`;
export const when = v =>
  v
    ? new Date(v).toLocaleString([], {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
export const human = k =>
  String(k)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, s => s.toUpperCase());

// A readable list of the simple values of an object (nested things are summarised, never dumped as code).
export function facts(obj, { labels = {}, skip = [], format = {} } = {}) {
  const rows = Object.entries(obj || {})
    .filter(([k]) => !skip.includes(k))
    .map(([k, v]) => {
      if (v && typeof v === 'object') v = Array.isArray(v) ? lt('{a} items', { a: v.length }) : null;
      return v == null
        ? null
        : h(
            'div',
            { class: 'fact' },
            h('dt', {}, labels[k] || human(k)),
            h(
              'dd',
              {},
              format[k] ? format[k](v) : typeof v === 'boolean' ? (v ? lt('Yes') : lt('No')) : String(v),
            ),
          );
    })
    .filter(Boolean);
  return rows.length ? h('dl', { class: 'facts' }, rows) : empty({ title: lt('Nothing to show yet') });
}

// A plain table: cols = [{ label, get(row) }].
export function grid(rows, cols, { emptyText = lt('Nothing to show yet.') } = {}) {
  if (!rows?.length) return h('p', { class: 'muted' }, emptyText);
  return h(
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
          cols.map(c => h('th', { scope: 'col' }, c.label)),
        ),
      ),
      h(
        'tbody',
        {},
        rows.map(r =>
          h(
            'tr',
            {},
            cols.map(c => h('td', {}, c.get(r) ?? '—')),
          ),
        ),
      ),
    ),
  );
}
export const pill = (text, tone = 'neutral') => h('span', { class: `chip chip-${tone}` }, text);
export const toneFor = band =>
  ({
    high: 'problem',
    red: 'problem',
    medium: 'waiting',
    amber: 'waiting',
    low: 'covered',
    green: 'covered',
  })[String(band).toLowerCase()] || 'neutral';

export async function download(method, path, file) {
  const blob = await api.req(method, path, null, { blob: true });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: file });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const downloadButton = (label, method, path, file, opts = {}) =>
  actionButton(label, () => download(method, path, file), { icon: 'download', ...opts });

// Runs a request, paints the result with `draw`, shows a plain error otherwise.
export async function run(box, request, draw) {
  clear(box).append(h('p', { class: 'muted', role: 'status' }, lt('Working…')));
  try {
    const res = await request();
    clear(box);
    draw(res, box);
  } catch (e) {
    clear(box).append(h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    toast(e.plain || e.message, { tone: 'error' });
  }
}
export const lookup = async kind =>
  (await api.get('/api/v1/b3/lookup/' + kind).catch(() => ({ items: [] }))).items;

// A plain table of the simple values in a list of rows (nested values are left out, times become dates). Used for check results.
export function rowsTable(rows, { limit = 50, emptyText = lt('Nothing to fix here.') } = {}) {
  if (!rows?.length) return h('p', { class: 'muted' }, emptyText);
  const keys = Object.keys(rows[0]).filter(k => rows.some(r => r[k] != null && typeof r[k] !== 'object'));
  const cell = (k, v) =>
    v == null ? '—' : /(^|[a-z])(start|end|at|time|ts)$/i.test(k) && Number(v) > 1e11 ? when(v) : String(v);
  return grid(
    rows.slice(0, limit),
    keys.map(k => ({ label: human(k), get: r => cell(k, r[k]) })),
  );
}
