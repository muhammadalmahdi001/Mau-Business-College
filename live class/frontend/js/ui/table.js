// Sortable, optionally filterable data table with plain-word empty state.
import { h, clear } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { empty } from './empty.js';

// columns: [{ key, label, render(row), value(row), num, sortable }]
export function dataTable({
  columns,
  rows = [],
  emptyTitle = 'Nothing here yet',
  emptyText,
  rowKey,
  caption,
  initialSort,
} = {}) {
  let data = rows,
    sort = initialSort || null;
  const wrap = h('div', {
    class: 'table-wrap',
    tabindex: '0',
    role: 'region',
    'aria-label': 'Table, scrolls sideways',
  });
  const body = h('div');
  wrap.append(body);

  function sorted() {
    if (!sort) return data;
    const col = columns.find(c => c.key === sort.key);
    const get = r => (col.value ? col.value(r) : r[col.key]);
    return [...data].sort((a, b) => {
      const x = get(a),
        y = get(b);
      const c = x > y ? 1 : x < y ? -1 : 0;
      return sort.dir === 'asc' ? c : -c;
    });
  }

  function draw() {
    clear(body);
    if (!data.length) {
      body.append(empty({ icon: 'list', title: emptyTitle, text: emptyText }));
      return;
    }
    const table = h(
      'table',
      { class: 'table' },
      caption ? h('caption', { class: 'sr-only' }, caption) : null,
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          columns.map(c => {
            const active = sort?.key === c.key;
            const th = h('th', {
              scope: 'col',
              class: c.num ? 'num' : '',
              'aria-sort': active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none',
            });
            if (c.sortable === false || (!c.value && !c.key)) th.append(c.label);
            else
              th.append(
                h(
                  'button',
                  {
                    type: 'button',
                    onclick: () => {
                      sort = { key: c.key, dir: active && sort.dir === 'asc' ? 'desc' : 'asc' };
                      draw();
                    },
                  },
                  c.label,
                  active ? icon(sort.dir === 'asc' ? 'chevron' : 'chevron', { size: 14 }) : null,
                ),
              );
            return th;
          }),
        ),
      ),
      h(
        'tbody',
        {},
        sorted().map(r =>
          h(
            'tr',
            { 'data-key': rowKey ? rowKey(r) : undefined },
            columns.map(c =>
              h('td', { class: c.num ? 'num' : '' }, c.render ? c.render(r) : (r[c.key] ?? '—')),
            ),
          ),
        ),
      ),
    );
    body.append(table);
  }

  draw();
  return {
    el: wrap,
    set(next) {
      data = next;
      draw();
    },
    rows: () => data,
  };
}

// Compact key/value list.
export function kvList(pairs) {
  const dl = h('dl', { class: 'kv' });
  for (const [k, v] of pairs) {
    if (v === undefined || v === null || v === '') continue;
    dl.append(h('dt', {}, k), h('dd', {}, v));
  }
  return dl;
}

// Shows any server object as readable rows: nested objects become "a / b" labels, arrays become counts or lists.
export function objectRows(obj, { skip = [], labels = {} } = {}) {
  const out = [];
  const walk = (o, prefix) => {
    for (const [k, v] of Object.entries(o || {})) {
      if (skip.includes(k)) continue;
      const label =
        labels[k] ||
        (prefix ? prefix + ' / ' : '') +
          k
            .replace(/([a-z])([A-Z])/g, '$1 $2')
            .replace(/_/g, ' ')
            .replace(/^./, c => c.toUpperCase());
      if (v === null || v === undefined) continue;
      if (Array.isArray(v))
        out.push([
          label,
          v.length && typeof v[0] !== 'object'
            ? v.join(', ')
            : `${v.length} item${v.length === 1 ? '' : 's'}`,
        ]);
      else if (typeof v === 'object') walk(v, label);
      else if (typeof v === 'boolean') out.push([label, v ? 'Yes' : 'No']);
      else if (typeof v === 'number' && /(At|Start|End|Ts)$/.test(k) && v > 1e12)
        out.push([label, new Date(v).toLocaleString('en-GB')]);
      else out.push([label, String(v)]);
    }
  };
  walk(obj, '');
  return out;
}
