import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { announce } from '../core/dom.js';

let host = null;
function ensureHost() {
  if (host && document.body.contains(host)) return host;
  host = document.getElementById('toasts') || h('div', { id: 'toasts' });
  host.className = 'toasts';
  if (!host.parentNode) document.body.append(host);
  return host;
}

// toast('Saved'), toast('Could not save', { tone: 'error' })
export function toast(message, opts = {}) {
  // Older modules call toast(text, true) for an error.
  const { tone = opts === true ? 'error' : 'info', ms = 5000, action } = typeof opts === 'object' ? opts : {};
  const box = ensureHost();
  const el = h(
    'div',
    {
      class: ['toast', tone === 'error' && 'is-error', tone === 'success' && 'is-success'],
      role: tone === 'error' ? 'alert' : 'status',
    },
    icon(tone === 'error' ? 'alert' : tone === 'success' ? 'check-circle' : 'info'),
    h('div', {}, message),
    action
      ? h(
          'button',
          {
            type: 'button',
            onclick: () => {
              action.run();
              el.remove();
            },
          },
          action.label,
        )
      : null,
    h(
      'button',
      { type: 'button', 'aria-label': 'Dismiss message', onclick: () => el.remove() },
      icon('x', { size: 16 }),
    ),
  );
  box.append(el);
  announce(message, tone === 'error' ? 'assertive' : 'polite');
  if (ms) setTimeout(() => el.remove(), ms);
  while (box.children.length > 4) box.firstChild.remove();
  return el;
}
