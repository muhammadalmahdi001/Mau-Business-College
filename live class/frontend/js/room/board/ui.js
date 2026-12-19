// Small UI pieces shared by the board's panels: glyphs, buttons, floating panels, fields.
import { h, svg } from '../../core/dom.js';
import { lt } from '../../learn/i18n.js';

const G = {
  select: ['M5 3l12 9-5 1 3 6-2.5 1.2L9.5 14 6 17z'],
  lasso: ['M12 4c4.4 0 8 1.8 8 4s-3.6 4-8 4-8-1.8-8-4 3.6-4 8-4z', 'M9 12.5c-1 2.5 0 4.5 3 5.5'],
  pen: ['M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19z', 'M14.5 6.5l3 3'],
  highlighter: ['M9 14l6-6 3 3-6 6H9z', 'M5 20h8', 'M9 14l-2 4h4'],
  eraser: ['M8 18l-4-4 9-9 7 7-6 6z', 'M20 18H9', 'M7 11l6 6'],
  shape: ['M4 4h9v9H4z', 'M14 11a5 5 0 1 0 6 6 5 5 0 0 0-6-6z'],
  text: ['M5 6V4h14v2', 'M12 4v16', 'M9 20h6'],
  sticky: ['M5 4h14v11l-5 5H5z', 'M14 20v-5h5'],
  symbol: ['M3 12h4l2-5 4 10 2-5h6'],
  image: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 3-3 4 4', 'M9 9.5a1 1 0 1 0 0-.01'],
  table: ['M4 5h16v14H4z', 'M4 10h16', 'M4 15h16', 'M10 5v14', 'M15 5v14'],
  graph: ['M4 4v16h16', 'M6 16c3-9 6-9 8-4s3 4 5-6'],
  formula: ['M6 5h11l-6 7 6 7H6'],
  chart: ['M5 20V11', 'M11 20V5', 'M17 20v-6', 'M3 20h18'],
  solid: ['M12 3l8 4v9l-8 5-8-5V7z', 'M4 7l8 4 8-4', 'M12 11v10'],
  ruler: ['M3 15l12-12 6 6L9 21z', 'M7 11l2 2', 'M10 8l2 2', 'M13 5l2 2'],
  protractor: ['M3 18a9 9 0 0 1 18 0z', 'M12 18V10', 'M12 18l5-6'],
  setsq: ['M4 4v16h16z', 'M8 12v4h4'],
  measure: ['M4 16l12-12 4 4L8 20z', 'M7 13l2 2', 'M10 10l2 2'],
  dim: ['M4 8v8', 'M20 8v8', 'M4 12h16', 'M7 10l-3 2 3 2', 'M17 10l3 2-3 2'],
  laser: ['M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0', 'M12 3v4', 'M12 17v4', 'M3 12h4', 'M17 12h4'],
  hand: [
    'M8 12V6a1.5 1.5 0 0 1 3 0v5',
    'M11 11V4.5a1.5 1.5 0 0 1 3 0V11',
    'M14 11V6a1.5 1.5 0 0 1 3 0v8c0 4-2 6-5 6-2.5 0-4-1-5-3l-2-4a1.4 1.4 0 0 1 2.3-1.3L8 14',
  ],
  mic: [
    'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3z',
    'M6 11a6 6 0 0 0 12 0',
    'M12 17v4',
    'M9 21h6',
  ],
  timer: ['M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M12 9v4l3 2', 'M9 2h6'],
  dice: ['M4 4h16v16H4z', 'M8.5 8.5h.01', 'M15.5 8.5h.01', 'M12 12h.01', 'M8.5 15.5h.01', 'M15.5 15.5h.01'],
  groups: [
    'M7 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'M17 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'M2 20c0-3 2.2-5 5-5s5 2 5 5',
    'M12 20c0-3 2.2-5 5-5s5 2 5 5',
  ],
  undo: ['M9 7L4 12l5 5', 'M4 12h10a6 6 0 0 1 0 12'],
  redo: ['M15 7l5 5-5 5', 'M20 12H10a6 6 0 0 0 0 12'],
  zoomin: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'm20 20-4-4', 'M11 8v6', 'M8 11h6'],
  zoomout: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'm20 20-4-4', 'M8 11h6'],
  fit: ['M4 9V4h5', 'M20 9V4h-5', 'M4 15v5h5', 'M20 15v5h-5'],
  expand: ['M14 4h6v6', 'M10 20H4v-6', 'm20 4-7 7', 'm4 20 7-7'],
  spot: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  page: ['M6 3h9l4 4v14H6z', 'M15 3v4h4'],
  more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
  library: ['M4 4h4v16H4z', 'M10 4h4v16h-4z', 'M16 6l4 1-3 13-4-1z'],
  history: ['M4 12a8 8 0 1 0 3-6.2', 'M4 4v4h4', 'M12 8v5l3 2'],
  export: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 20h16'],
  settings: [
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    'M19 12l2-1-2-4-2.2.8-1.8-1-.5-2.3H10l-.5 2.3-1.8 1L5.5 7 3 11l2 1v1l-2 1 2.5 4 2.2-.8 1.8 1 .5 2.3h4l.5-2.3 1.8-1 2.2.8L21 15l-2-1z',
  ],
  help: [
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
    'M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7',
    'M12 17h.01',
  ],
  magic: [
    'M5 19L16 8',
    'M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1z',
    'M19 12l.7 1.3L21 14l-1.3.7L19 16l-.7-1.3L17 14l1.3-.7z',
  ],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'],
  copy: ['M8 8h11v12H8z', 'M5 16V4h11'],
  group: ['M4 4h7v7H4z', 'M13 13h7v7h-7z', 'M11 7.5h2.5V13'],
  lock: ['M6 11h12v9H6z', 'M8 11V8a4 4 0 0 1 8 0v3'],
  front: ['M8 8h12v12H8z', 'M4 4h9v3'],
  check: ['M5 12l5 5 9-10'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  mind: [
    'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    'M3 5h4v3',
    'M17 5h4v3',
    'M3 19h4v-3',
    'M17 19h4v-3',
    'M9.3 10L7 8',
    'M14.7 10L17 8',
    'M9.3 14L7 16',
    'M14.7 14L17 16',
  ],
  code: ['M9 7l-5 5 5 5', 'M15 7l5 5-5 5', 'M13 5l-2 14'],
  hand2: ['M7 4v10l3-2 3 6 2-1-3-6h4z'],
};
export const glyph = (name, size = 22) =>
  svg(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 1.9,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      focusable: 'false',
    },
    ...(G[name] || G.more).map(d => svg('path', { d })),
  );
export const hasGlyph = n => !!G[n];

export function tbtn(name, label, onclick, { pressed, disabled, hint, small, key } = {}) {
  label = lt(label);
  const b = h(
    'button',
    {
      type: 'button',
      class: ['bd-btn', small && 'small'],
      title: key ? `${label} (${key})` : label,
      'aria-label': label,
      disabled,
      'aria-pressed': pressed === undefined ? undefined : String(!!pressed),
    },
    glyph(name, small ? 18 : 22),
    hint ? h('span', { class: 'bd-btn-l' }, hint) : null,
  );
  b.addEventListener('click', e => onclick(e, b));
  return b;
}
export const textBtn = (label, onclick, { kind = '', title, disabled } = {}) => {
  label = lt(label);
  title = title ? lt(title) : undefined;
  const b = h('button', { type: 'button', class: ['bd-tbtn', kind], title: title || label, disabled }, label);
  b.addEventListener('click', e => onclick(e, b));
  return b;
};
export function field(label, input, hint) {
  label = lt(label);
  const id = 'bdf' + Math.random().toString(36).slice(2, 8);
  input.id = id;
  return h(
    'div',
    { class: 'bd-field' },
    h('label', { for: id }, label),
    input,
    hint ? h('div', { class: 'bd-hint' }, hint) : null,
  );
}
export const numInput = (value, { min, max, step = 'any', onInput } = {}) => {
  const i = h('input', {
    type: 'number',
    inputmode: 'decimal',
    value: String(value),
    min,
    max,
    step,
    class: 'bd-in',
  });
  if (onInput) i.addEventListener('input', () => onInput(i));
  return i;
};
export const select = (options, value, onChange) => {
  const s = h(
    'select',
    { class: 'bd-in' },
    options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)),
  );
  s.addEventListener('change', () => onChange(s.value, s));
  return s;
};
// A floating panel that sits on the board without blocking it. Returns { el, close, setTitle, body }.
export function panel(ctl, { title, wide = false, side = 'right', onClose, id }) {
  title = lt(title);
  ctl.panels.get(id)?.close();
  const body = h('div', { class: 'bd-panel-body' });
  const t = h('h3', { class: 'bd-panel-t' }, title);
  const close = () => {
    el.remove();
    ctl.panels.delete(id);
    onClose?.();
  };
  const x = h('button', { type: 'button', class: 'bd-x', 'aria-label': 'Close' }, glyph('close', 18));
  x.addEventListener('click', close);
  const el = h(
    'section',
    { class: ['bd-panel', wide && 'wide', 'side-' + side], role: 'dialog', 'aria-label': title },
    h('header', {}, t, x),
    body,
  );
  el.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  });
  ctl.wrap.append(el);
  ctl.panels.set(id, { el, close });
  return { el, body, close, setTitle: s => (t.textContent = s) };
}
export const closeAllPanels = ctl => [...ctl.panels.values()].forEach(p => p.close());
export const note = (text, tone = '') => h('p', { class: ['bd-note', tone] }, lt(text));
