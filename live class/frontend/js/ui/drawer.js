import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';

export function openDrawer({ title, body, onClose }) {
  const previous = document.activeElement;
  const overlay = h('div', { class: 'drawer-overlay' });
  const close = h(
    'button',
    { type: 'button', class: 'btn btn-icon', 'aria-label': 'Close panel' },
    icon('x'),
  );
  const content = h('div', { class: 'drawer-body' }, body);
  const panel = h(
    'aside',
    { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'drawer-head' }, h('h2', { style: { fontSize: '1.25rem' } }, title), close),
    content,
  );
  const shut = () => {
    overlay.remove();
    panel.remove();
    document.removeEventListener('keydown', onKey);
    previous?.focus?.();
    onClose?.();
  };
  const onKey = e => {
    if (e.key === 'Escape') shut();
  };
  close.addEventListener('click', shut);
  overlay.addEventListener('click', shut);
  document.addEventListener('keydown', onKey);
  document.body.append(overlay, panel);
  close.focus();
  return { close: shut, content };
}
