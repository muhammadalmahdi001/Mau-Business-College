import { h } from '../core/dom.js';
import { clamp } from '../core/format.js';

export function progress({ value, label, detail, right, tone = 'green' } = {}) {
  const pct = clamp(Math.round(value || 0), 0, 100);
  return h(
    'div',
    { class: 'progress' },
    label
      ? h('div', { class: 'progress-row' }, h('span', {}, label), h('span', { class: 'pct' }, pct + '%'))
      : null,
    h(
      'div',
      {
        class: 'progress-track',
        role: 'progressbar',
        'aria-valuemin': 0,
        'aria-valuemax': 100,
        'aria-valuenow': pct,
        'aria-label': label || 'Progress',
      },
      h('div', { class: ['progress-fill', tone === 'amber' && 'amber'], style: { width: pct + '%' } }),
    ),
    detail || right
      ? h('div', { class: 'progress-meta' }, h('span', {}, detail || ''), h('span', {}, right || ''))
      : null,
  );
}

export function meter(value01) {
  const fill = h('i', { style: { width: clamp(value01 * 100, 0, 100) + '%' } });
  const el = h(
    'div',
    {
      class: 'meter',
      role: 'meter',
      'aria-valuemin': 0,
      'aria-valuemax': 100,
      'aria-valuenow': Math.round(clamp(value01 * 100, 0, 100)),
      'aria-label': 'Microphone level',
    },
    fill,
  );
  el.set = v => {
    fill.style.width = clamp(v * 100, 0, 100) + '%';
    el.setAttribute('aria-valuenow', String(Math.round(v * 100)));
  };
  return el;
}
