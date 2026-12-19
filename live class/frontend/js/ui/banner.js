import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';

const ICON = { info: 'info', waiting: 'clock', problem: 'alert', covered: 'check-circle', live: 'record' };

export function banner(tone, title, text, action) {
  return h(
    'div',
    { class: ['banner', 'banner-' + tone], role: tone === 'problem' ? 'alert' : 'status' },
    icon(ICON[tone] || 'info'),
    h(
      'div',
      { class: 'banner-body' },
      title ? h('div', { class: 'banner-title' }, title) : null,
      text ? h('div', {}, text) : null,
    ),
    action || null,
  );
}
