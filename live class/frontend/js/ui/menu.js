// Dropdown menu button and split button. Arrow keys move between items; Escape closes.
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';

export function menuButton({
  label,
  iconName = 'more',
  items,
  kind = 'icon',
  small = false,
  align = 'right',
}) {
  const wrap = h('div', { class: 'menu-wrap' });
  const trigger = h('button', {
    type: 'button',
    class: ['btn', kind === 'icon' ? 'btn-icon' : 'btn-secondary', small && 'btn-small'],
    'aria-haspopup': 'menu',
    'aria-expanded': 'false',
    'aria-label': kind === 'icon' ? label : undefined,
    title: label,
  });
  trigger.append(icon(iconName));
  if (kind !== 'icon') trigger.append(h('span', {}, label), icon('chevron', { size: 18 }));
  let menu = null;
  const close = () => {
    if (!menu) return;
    menu.remove();
    menu = null;
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', outside, true);
  };
  const outside = e => {
    if (!wrap.contains(e.target)) close();
  };
  trigger.addEventListener('click', () => {
    if (menu) {
      close();
      return;
    }
    menu = h('div', {
      class: 'menu',
      role: 'menu',
      style: align === 'left' ? { left: 0, right: 'auto' } : {},
    });
    for (const it of (typeof items === 'function' ? items() : items).filter(Boolean)) {
      if (it.separator) {
        menu.append(h('div', { class: 'menu-sep', role: 'separator' }));
        continue;
      }
      const b = h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          class: it.danger ? 'menu-danger' : '',
          onclick: async () => {
            close();
            trigger.focus();
            await it.run();
          },
        },
        it.icon ? icon(it.icon) : null,
        it.label,
      );
      menu.append(b);
    }
    wrap.append(menu);
    trigger.setAttribute('aria-expanded', 'true');
    menu.querySelector('button')?.focus();
    document.addEventListener('mousedown', outside, true);
  });
  wrap.addEventListener('keydown', e => {
    if (!menu) return;
    const btns = [...menu.querySelectorAll('button')],
      i = btns.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      btns[(i + 1) % btns.length].focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      btns[(i - 1 + btns.length) % btns.length].focus();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      trigger.focus();
    }
  });
  wrap.append(trigger);
  wrap.close = close;
  return wrap;
}

// Primary action with a drop-down of alternatives, e.g. "Approve" with "Approve and add note".
export function splitButton({ label, onclick, items, icon: iconName }) {
  const main = h(
    'button',
    { type: 'button', class: 'btn btn-primary', onclick },
    iconName ? icon(iconName) : null,
    h('span', {}, label),
  );
  const menu = menuButton({ label: 'More ways to ' + label.toLowerCase(), iconName: 'chevron', items });
  menu.querySelector('button').className = 'btn btn-primary';
  return h('div', { class: 'btn-split' }, main, menu);
}
