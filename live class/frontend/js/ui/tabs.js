// Tabs with roving focus, arrow-key navigation and optional count badges.
import { h } from '../core/dom.js';

export function tabs(items, { selected, onselect, label = 'Sections', idPrefix = 'tab' } = {}) {
  let current = selected || items[0]?.id;
  const list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': label });
  const nodes = new Map();
  const draw = () => {
    for (const [id, n] of nodes) {
      n.setAttribute('aria-selected', String(id === current));
      n.tabIndex = id === current ? 0 : -1;
    }
  };
  for (const it of items) {
    const n = h(
      'button',
      {
        type: 'button',
        class: 'tab',
        role: 'tab',
        id: `${idPrefix}-${it.id}`,
        'aria-controls': `${idPrefix}-panel`,
        onclick: () => select(it.id),
      },
      it.label,
    );
    if (it.count) n.append(h('span', { class: 'count' }, it.count));
    nodes.set(it.id, n);
    list.append(n);
  }
  function select(id, focus = false) {
    current = id;
    draw();
    if (focus) nodes.get(id)?.focus();
    onselect?.(id);
  }
  list.addEventListener('keydown', e => {
    const ids = [...nodes.keys()],
      i = ids.indexOf(current);
    const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (move) {
      e.preventDefault();
      select(ids[(i + move + ids.length) % ids.length], true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      select(ids[0], true);
    } else if (e.key === 'End') {
      e.preventDefault();
      select(ids[ids.length - 1], true);
    }
  });
  draw();
  return {
    el: list,
    select,
    current: () => current,
    setCount(id, count) {
      const n = nodes.get(id);
      if (!n) return;
      n.querySelector('.count')?.remove();
      if (count) n.append(h('span', { class: 'count' }, count));
    },
    panelAttrs: { id: `${idPrefix}-panel`, role: 'tabpanel', tabindex: 0 },
  };
}
