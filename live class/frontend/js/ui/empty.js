import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';

// An empty screen is an invitation to act: say what is missing and offer the next step.
export function empty({ icon: iconName = 'folder', title, text, action } = {}) {
  return h(
    'div',
    { class: 'empty' },
    icon(iconName),
    h('h3', {}, title),
    text ? h('p', {}, text) : null,
    action || null,
  );
}

export function skeleton(lines = 3) {
  return h(
    'div',
    { 'aria-hidden': 'true' },
    Array.from({ length: lines }, (_, i) =>
      h('div', { class: 'skeleton skeleton-line', style: { width: [92, 78, 64, 85][i % 4] + '%' } }),
    ),
  );
}

export function loading(label = 'Loading') {
  return h(
    'div',
    { role: 'status', 'aria-live': 'polite' },
    h('span', { class: 'sr-only' }, label),
    skeleton(3),
  );
}

export function errorBox(err, retry) {
  return h(
    'div',
    { class: 'banner banner-problem', role: 'alert' },
    icon('alert'),
    h(
      'div',
      { class: 'banner-body' },
      h('div', { class: 'banner-title' }, 'We could not load this'),
      h('div', {}, err?.plain || err?.message || 'Try again in a moment.'),
    ),
    retry
      ? h('button', { type: 'button', class: 'btn btn-secondary btn-small', onclick: retry }, 'Try again')
      : null,
  );
}
