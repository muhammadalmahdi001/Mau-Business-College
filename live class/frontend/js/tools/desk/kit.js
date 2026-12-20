// Class desk building blocks. Every desk screen is written by hand for its own question; this file only holds the
// plain frame they share: a titled panel that loads one answer (and can refresh itself), a tab group that opens its
// screens one at a time, and a few small readable pieces (minutes, a coloured verdict, a labelled bar).
import { h, clear } from '../../core/dom.js';
import { card } from '../../ui/misc.js';
import { button } from '../../ui/button.js';
import { tabs } from '../../ui/tabs.js';
import { toast } from '../../ui/toast.js';
import { lt } from '../../learn/i18n.js';

export const mins = v =>
  v == null || Number.isNaN(Number(v)) ? '—' : lt('{a} min', { a: Math.round(Number(v) * 10) / 10 });
export const secs = v => {
  if (v == null || Number.isNaN(Number(v))) return '—';
  const n = Math.round(Number(v));
  return n < 90 ? lt('{a} s', { a: n }) : lt('{a} min', { a: Math.round(n / 6) / 10 });
};
export const clock = ts =>
  ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
export const dayTime = ts =>
  ts
    ? new Date(ts).toLocaleString([], {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
export const kbps = v =>
  v == null ? '—' : v >= 1000 ? `${Math.round(v / 100) / 10} Mbps` : `${Math.round(v)} kbps`;
export const ms = v => (v == null ? '—' : v < 1000 ? `${Math.round(v)} ms` : `${Math.round(v / 100) / 10} s`);
export const percent = v => (v == null || Number.isNaN(Number(v)) ? '—' : `${Math.round(Number(v))}%`);
export const plain = e => e?.plain || e?.message || String(e);

// A sentence in a coloured box: good news, a warning, or a problem. `tone` is ok | warn | bad | info.
export function verdict(tone, text, detail) {
  const mark = { ok: '✓', warn: '!', bad: '✕', info: 'i' }[tone] || 'i';
  return h(
    'div',
    { class: `desk-verdict desk-${tone}`, role: tone === 'bad' ? 'alert' : 'status' },
    h('span', { class: 'desk-mark', 'aria-hidden': 'true' }, mark),
    h('div', {}, h('strong', {}, text), detail ? h('p', { class: 'muted' }, detail) : null),
  );
}

// A horizontal bar with a label and a value, for a share of something (0 to 100).
export function bar(label, value, { text, tone = 'ok', max = 100 } = {}) {
  const pct = Math.max(0, Math.min(100, max ? (Number(value) / max) * 100 : 0));
  return h(
    'div',
    { class: 'desk-bar' },
    h(
      'div',
      { class: 'desk-bar-row' },
      h('span', {}, label),
      h('span', { class: 'muted' }, text ?? percent(pct)),
    ),
    h(
      'div',
      {
        class: 'desk-bar-track',
        role: 'progressbar',
        'aria-valuemin': 0,
        'aria-valuemax': 100,
        'aria-valuenow': Math.round(pct),
        'aria-label': label,
      },
      h('span', { class: `desk-bar-fill desk-${tone}`, style: { width: `${pct}%` } }),
    ),
  );
}

// Big numbers in a row. items: [{ label, value, hint, tone }]
export function figures(items) {
  return h(
    'div',
    { class: 'desk-figures' },
    items.map(i =>
      h(
        'div',
        { class: ['desk-figure', i.tone && `desk-${i.tone}`] },
        h('div', { class: 'desk-figure-value' }, i.value ?? '—'),
        h('div', { class: 'desk-figure-label' }, i.label),
        i.hint ? h('div', { class: 'muted small' }, i.hint) : null,
      ),
    ),
  );
}

// A table of rows; `cols` are { label, get(row), align?, cls?(row) }. Wide tables scroll inside their own box.
export function rowsTable(rows, cols, { emptyText = lt('Nothing to show yet.'), caption, limit = 200 } = {}) {
  if (!rows?.length) return h('p', { class: 'muted' }, emptyText);
  const shown = rows.slice(0, limit);
  return h(
    'div',
    {
      class: 'table-wrap',
      tabindex: '0',
      role: 'region',
      'aria-label': caption || lt('Table, scrolls sideways'),
    },
    h(
      'table',
      { class: 'table' },
      caption ? h('caption', { class: 'sr-only' }, caption) : null,
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          cols.map(c => h('th', { scope: 'col', class: c.align === 'end' ? 'num' : '' }, c.label)),
        ),
      ),
      h(
        'tbody',
        {},
        shown.map(r =>
          h(
            'tr',
            {
              class:
                cols
                  .map(c => c.rowClass?.(r))
                  .filter(Boolean)
                  .join(' ') || null,
            },
            cols.map(c => h('td', { class: c.align === 'end' ? 'num' : '' }, c.get(r) ?? '—')),
          ),
        ),
      ),
    ),
    rows.length > limit
      ? h('p', { class: 'muted small' }, lt('Showing the first {a} of {b}.', { a: limit, b: rows.length }))
      : null,
  );
}

// A panel that loads one answer from the server and draws it. draw(result, box, reload) must return nothing or append to box.
// every: refresh every N seconds (0 = only on request). The refresh stops when the panel is removed or stop() is called.
export function panel(c, { title, why, path, draw, every = 0, level = 'h3', actions = [], query, missing }) {
  const box = h('div', { class: 'stack', 'aria-live': 'polite' });
  const stamp = h('span', { class: 'muted small' });
  let timer = null;
  let dead = false;
  const reload = async ({ quiet = false } = {}) => {
    if (dead) return;
    if (!quiet || !box.firstChild)
      clear(box).append(h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
    try {
      const qs = query ? query() : '';
      const res = await c.api.get(path + (qs ? (path.includes('?') ? '&' : '?') + qs : ''));
      if (dead) return;
      const next = h('div', { class: 'stack' });
      draw(res, next, reload);
      clear(box).append(...next.childNodes);
      stamp.textContent = lt('Updated {a}', { a: clock(Date.now()) });
    } catch (e) {
      if (dead) return;
      if (missing && (e?.status === 404 || e?.status === 409))
        return void clear(box).append(h('p', { class: 'muted' }, missing));
      clear(box).append(h('p', { class: 'error', role: 'alert' }, plain(e)));
    }
  };
  const head = h(
    'div',
    { class: 'row desk-panel-actions' },
    ...actions,
    button(lt('Refresh'), {
      icon: 'refresh',
      onclick: () => reload().catch(e => toast(plain(e), { tone: 'error' })),
    }),
    stamp,
  );
  const el = card(
    title,
    h('div', { class: 'stack' }, why ? h('p', { class: 'muted' }, why) : null, head, box),
    {
      headingLevel: level,
    },
  );
  reload();
  if (every) timer = setInterval(() => reload({ quiet: true }), every * 1000);
  return {
    el,
    reload,
    stop: () => {
      dead = true;
      clearInterval(timer);
    },
  };
}

// A group of screens behind tabs. items: [{ id, label, build }]; build() returns an element or { el, stop }.
export function group(items, { label = lt('Sections'), prefix = 'desk' } = {}) {
  const body = h('div', { class: 'stack' });
  let stop = null;
  const t = tabs(
    items.map(i => ({ id: i.id, label: i.label })),
    {
      label,
      idPrefix: prefix,
      onselect: id => show(id),
    },
  );
  function show(id) {
    stop?.();
    stop = null;
    clear(body);
    const it = items.find(x => x.id === id) || items[0];
    const out = it.build();
    body.append(out.el || out);
    stop = out.stop || null;
  }
  Object.entries(t.panelAttrs).forEach(([k, v]) => body.setAttribute(k, v));
  show(items[0].id);
  return { el: h('div', { class: 'stack' }, t.el, body), stop: () => stop?.(), select: t.select };
}

// Several panels stacked on one screen, stopped together.
export function stack(...parts) {
  const live = parts.filter(Boolean);
  return {
    el: h(
      'div',
      { class: 'stack' },
      live.map(p => p.el || p),
    ),
    stop: () => live.forEach(p => p.stop?.()),
  };
}
