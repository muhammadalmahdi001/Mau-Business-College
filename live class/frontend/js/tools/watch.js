// Building blocks for the L6 administration screens (security, system health, capacity, privacy, messaging, evidence).
// Every screen decides its own words, columns and advice; this file only draws the repeating parts:
// a list of checks that load when opened, a sub-tab strip, formatters for sizes and times, and a saving helper.
import { h, clear, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { tabs } from '../ui/tabs.js';
import { toast } from '../ui/toast.js';
import { chip } from '../ui/chip.js';
import { actionButton, button } from '../ui/button.js';
import { lt } from '../learn/i18n.js';
import { grid, human, when, rowsTable } from './kit.js';

// ---------- formatters ----------
export const mb = v =>
  v == null ? '—' : v >= 1024 ? `${(v / 1024).toFixed(1)} GB` : `${Math.round(v * 10) / 10} MB`;
export const kb = v => (v == null ? '—' : v >= 1024 ? `${(v / 1024).toFixed(1)} MB` : `${Math.round(v)} KB`);
export const ms = v => (v == null ? '—' : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
export const mins = v => {
  if (v == null) return '—';
  if (v < 60) return lt('{a} min', { a: Math.round(v) });
  if (v < 1440) return lt('{a} h', { a: (v / 60).toFixed(1) });
  return lt('{a} days', { a: (v / 1440).toFixed(1) });
};
export const days = v => (v == null ? '—' : lt('{a} days', { a: Math.round(v) }));
export const pc = v => (v == null || Number.isNaN(Number(v)) ? '—' : `${Math.round(Number(v) * 10) / 10}%`);
export const yesNo = v => (v ? lt('Yes') : lt('No'));
export const ago = v => {
  if (!v) return lt('never');
  const m = Math.round((Date.now() - Number(v)) / 60000);
  if (m < 1) return lt('just now');
  if (m < 60) return lt('{a} min ago', { a: m });
  if (m < 1440) return lt('{a} h ago', { a: Math.round(m / 60) });
  return lt('{a} days ago', { a: Math.round(m / 1440) });
};
export const whenAt = v => (v ? when(v) : '—');
export const hourLabel = s => String(s || '').slice(-5) || '—';

// A coloured chip for the words the server uses for levels.
const LEVELS = {
  ok: ['covered', 'check'],
  pass: ['covered', 'check'],
  good: ['covered', 'check'],
  low: ['covered', 'check'],
  fixed: ['covered', 'check'],
  present: ['covered', 'check'],
  warn: ['waiting', 'clock'],
  warning: ['waiting', 'clock'],
  medium: ['waiting', 'clock'],
  amber: ['waiting', 'clock'],
  due: ['waiting', 'clock'],
  watch: ['waiting', 'clock'],
  fail: ['problem', 'alert'],
  high: ['problem', 'alert'],
  critical: ['problem', 'alert'],
  red: ['problem', 'alert'],
  overdue: ['problem', 'alert'],
  missing: ['problem', 'alert'],
};
export const level = (word, label) => {
  const key = String(word || '')
    .toLowerCase()
    .split(' ')[0];
  const [tone, icon] = LEVELS[key] || ['neutral', 'info'];
  return chip(label || String(word ?? '—'), tone, icon);
};

// ---------- sub-tabs inside one administration tab ----------
// sections = [{ id, label, build: ctx => Promise<Node|{el, stop}> }]
export function sectioned(root, ctx, sections, { label = lt('Sections'), idPrefix = 'sub', start } = {}) {
  let active = sections.find(s => s.id === start)?.id || sections[0].id;
  let stopper = null;
  const panel = h('div', { class: 'stack', role: 'tabpanel' });
  const strip = tabs(
    sections.map(s => ({ id: s.id, label: s.label })),
    {
      selected: active,
      label,
      idPrefix,
      onselect: id => {
        active = id;
        draw();
      },
    },
  );
  Object.entries(strip.panelAttrs || {}).forEach(([k, v]) => panel.setAttribute(k, v));
  async function draw() {
    stopper?.stop?.();
    stopper = null;
    mount(panel, h('p', { class: 'muted', role: 'status' }, lt('Loading…')));
    try {
      const built = await sections.find(s => s.id === active).build(ctx);
      const el = built?.el || built;
      mount(panel, el);
      stopper = built?.stop ? built : null;
    } catch (e) {
      mount(panel, h('p', { class: 'error', role: 'alert' }, e.plain || e.message));
    }
  }
  root.append(strip.el, panel);
  ctx.scope?.add?.(() => stopper?.stop?.());
  draw();
  return { stop: () => stopper?.stop?.() };
}

// ---------- a list of checks ----------
// check = {
//   id, title, why,                     what the check looks at, in a sentence
//   path | load: () => Promise,        where to read it
//   count: res => number,              how many things need a look (default: rows.length)
//   rows: res => [],                   the rows to show
//   cols: [{ label, get(row) }],       columns (default: every simple value)
//   summary: res => string,            a sentence from the server, shown above the table
//   good: string, fix: string,         words for "nothing found" and for "what to do about it"
//   body: (res, el, reload) => void    draw something else instead of a table
// }
export function checkList(checks, { open = [] } = {}) {
  const list = h('div', { class: 'check-list' });
  const states = new Map();
  const items = checks.map(c => {
    const badge = h('span', { class: 'check-badge' }, chip(lt('Not checked yet'), 'neutral', 'info'));
    const body = h('div', { class: 'check-body stack' });
    const inputs = (c.filters || []).map(f => ({
      f,
      el: h('input', {
        class: 'input',
        type: 'number',
        value: f.value,
        min: f.min,
        max: f.max,
        'aria-label': f.label,
      }),
    }));
    const bar = inputs.length
      ? h(
          'div',
          { class: 'row-actions' },
          inputs.map(i =>
            h('label', { class: 'field inline' }, h('span', { class: 'field-label' }, i.f.label), i.el),
          ),
          button(lt('Check again'), { small: true, onclick: () => states.get(c.id)(true) }),
        )
      : null;
    const d = h(
      'details',
      { class: 'check', 'data-id': c.id },
      h('summary', {}, h('span', { class: 'check-title' }, c.title), badge),
      h('p', { class: 'muted' }, c.why),
      bar,
      body,
    );
    const query = () => {
      const q = inputs
        .filter(i => i.el.value !== '')
        .map(i => `${i.f.name}=${encodeURIComponent(i.el.value)}`)
        .join('&');
      return q ? (c.path.includes('?') ? '&' : '?') + q : '';
    };
    const state = { loaded: false, loading: null };
    const load = async (force = false) => {
      if (state.loaded && !force) return;
      if (state.loading) return state.loading;
      state.loading = (async () => {
        clear(body).append(h('p', { class: 'muted', role: 'status' }, lt('Checking…')));
        try {
          const res = await (c.load ? c.load() : api.get(c.path + query()));
          const rows = c.rows ? c.rows(res) : res?.rows || [];
          const n = c.count ? c.count(res) : rows.length;
          clear(badge).append(
            n
              ? chip(c.countWord ? c.countWord(n) : lt('{a} to look at', { a: n }), 'waiting', 'clock')
              : chip(lt('Nothing found'), 'covered', 'check'),
          );
          clear(body);
          const said = c.summary ? c.summary(res) : res?.summary;
          if (said) body.append(h('p', {}, said));
          if (c.tools) {
            const t = c.tools(res, () => load(true));
            if (t) body.append(t);
          }
          if (c.body) c.body(res, body, () => load(true));
          else if (!rows.length)
            body.append(h('p', { class: 'muted' }, c.good || lt('Nothing found. This check is clear.')));
          else
            body.append(
              c.cols
                ? grid(rows.slice(0, c.limit || 100), c.cols)
                : rowsTable(rows, { limit: c.limit || 100 }),
            );
          if (n && c.fix) body.append(h('p', { class: 'hint' }, c.fix));
          if (rows.length > (c.limit || 100))
            body.append(
              h(
                'p',
                { class: 'hint' },
                lt('Showing the first {a} of {b}.', { a: c.limit || 100, b: rows.length }),
              ),
            );
          state.loaded = true;
        } catch (e) {
          clear(badge).append(chip(lt('Could not check'), 'problem', 'alert'));
          clear(body).append(
            h('p', { class: 'error', role: 'alert' }, e.plain || e.message),
            button(lt('Try again'), { onclick: () => load(true), small: true }),
          );
        } finally {
          state.loading = null;
        }
      })();
      return state.loading;
    };
    d.addEventListener('toggle', () => {
      if (d.open) load();
    });
    if (open.includes(c.id)) d.open = true;
    states.set(c.id, load);
    return d;
  });
  list.append(...items);
  const all = async () => {
    const queue = [...states.values()];
    const worker = async () => {
      while (queue.length) await queue.shift()(true);
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  };
  const bar = h(
    'div',
    { class: 'row-actions' },
    actionButton(lt('Check everything'), all, { kind: 'secondary', icon: 'refresh' }),
    h('span', { class: 'hint' }, lt('Each check also loads when you open it.')),
  );
  const el = h('div', { class: 'stack' }, bar, list);
  el.querySelectorAll('details').forEach(d => {
    if (open.includes(d.dataset.id)) states.get(d.dataset.id)();
  });
  return { el, reload: all, load: id => states.get(id)?.(true) };
}

// ---------- small pieces ----------
export const note = text => h('p', { class: 'muted' }, text);
export const warnNote = text => h('p', { class: 'hint', role: 'note' }, text);
export const tiles = pairs =>
  h(
    'div',
    { class: 'stat-row' },
    pairs
      .filter(Boolean)
      .map(([label, value, sub]) =>
        h(
          'div',
          { class: 'stat' },
          h('div', { class: 'stat-label' }, label),
          h('div', { class: 'stat-value' }, value ?? '—'),
          sub ? h('div', { class: 'stat-sub' }, sub) : null,
        ),
      ),
  );
export const row = (...kids) => h('div', { class: 'row-actions' }, ...kids);

// Calls the server, tells the person what happened in plain words, and runs `then` after success.
export async function save(request, okText, then) {
  try {
    const res = await request();
    toast(okText, { tone: 'success' });
    await then?.(res);
    return res;
  } catch (e) {
    toast(e.plain || e.message, { tone: 'error' });
    return null;
  }
}

// A box that redraws itself from the server: draw(res, box) after every load, reload() after every change.
export function live(path, draw, { empty } = {}) {
  const box = h('div', { class: 'stack' });
  const reload = async () => {
    try {
      const res = await (typeof path === 'function' ? path() : api.get(path));
      clear(box);
      draw(res, box, reload);
    } catch (e) {
      clear(box).append(
        h('p', { class: 'error', role: 'alert' }, e.plain || e.message),
        button(lt('Try again'), { onclick: reload, small: true }),
      );
    }
  };
  reload();
  return { el: box, reload };
}
export { human };
