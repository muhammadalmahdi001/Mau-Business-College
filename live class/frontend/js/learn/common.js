// Shared pieces for the learner screens: zone, storage, the offline outbox wired to the API client,
// the seat limit read from the server, and small builders that several screens use.
import './icons-extra.js';
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { createOutbox } from './lib/outbox.js';
import { DEFAULT_ZONE } from './lib/time.js';
import { icon } from '../core/icons.js';

export const ZONE = DEFAULT_ZONE;

export function safeStorage() {
  try {
    const probe = '__lc_probe';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return null;
  }
}

export const outbox = createOutbox({ storage: safeStorage() });

// Send everything that was kept while the connection was down. Resolves with a report: { sent, dropped, kept, offline }.
export const flushOutbox = () => outbox.drain(entry => api.req(entry.method, entry.path, entry.body ?? null));

let limits = null;
// The class size limit as the server states it. Falls back to 21 (the platform's hard limit) if the call fails.
export async function loadLimits() {
  if (limits) return limits;
  try {
    limits = await api.get('/api/v1/public/limits', { quiet401: true });
  } catch {
    limits = { hardLimit: 21, maxParticipants: 21 };
  }
  return limits;
}

export const pctText = v => (v === null || v === undefined ? '—' : `${v}%`);

export const toneChip = tone =>
  ({ covered: 'chip-covered', waiting: 'chip-waiting', problem: 'chip-problem', info: 'chip-info' })[tone] ||
  'chip-neutral';

export function sectionTitle(text, iconName, level = 'h2') {
  return h(level, { class: 'sec-title' }, iconName ? icon(iconName, { size: 20 }) : null, text);
}

// A labelled number in a tile, with an optional hint line. Used by the hub, progress and achievements.
export function metric(label, value, { hint, tone = '', iconName } = {}) {
  return h(
    'div',
    { class: ['metric', tone && 'metric-' + tone] },
    iconName ? h('span', { class: 'metric-icon' }, icon(iconName, { size: 20 })) : null,
    h('div', { class: 'metric-value' }, value ?? '—'),
    h('div', { class: 'metric-label' }, label),
    hint ? h('div', { class: 'metric-hint' }, hint) : null,
  );
}

// A ring that fills to `value` percent. Pure SVG, with a text alternative.
export function ring(value, { size = 96, label = '', tone = 'green', stroke = 9 } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value ?? 0));
  const NS = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', `0 0 ${size} ${size}`);
  el.setAttribute('width', size);
  el.setAttribute('height', size);
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label || `${v} percent`);
  const mk = attrs => {
    const n = document.createElementNS(NS, 'circle');
    for (const [k, val] of Object.entries(attrs)) n.setAttribute(k, val);
    return n;
  };
  el.append(
    mk({ cx: size / 2, cy: size / 2, r, fill: 'none', stroke: 'var(--line)', 'stroke-width': stroke }),
    mk({
      cx: size / 2,
      cy: size / 2,
      r,
      fill: 'none',
      stroke: `var(--${tone})`,
      'stroke-width': stroke,
      'stroke-linecap': 'round',
      'stroke-dasharray': `${(c * v) / 100} ${c}`,
      transform: `rotate(-90 ${size / 2} ${size / 2})`,
    }),
  );
  return el;
}

export function backLink(href, label) {
  return h('a', { class: 'back-link', href }, icon('arrow-left', { size: 18 }), label);
}

export const debounceSave = (fn, ms = 900) => {
  let t;
  const run = (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
  run.flush = (...a) => {
    clearTimeout(t);
    return fn(...a);
  };
  run.cancel = () => clearTimeout(t);
  return run;
};
