// Turns the safe markdown tree from lib/markdown.js into elements. Text goes in as text nodes only.
import { h } from '../core/dom.js';
import { parseMarkdown } from './lib/markdown.js';

function inline(nodes) {
  return nodes.map(n => {
    switch (n.type) {
      case 'text':
        return n.text;
      case 'strong':
        return h('strong', {}, inline(n.children));
      case 'em':
        return h('em', {}, inline(n.children));
      case 'code':
        return h('code', {}, n.text);
      case 'link':
        return h('a', { href: n.href, target: '_blank', rel: 'noopener noreferrer' }, inline(n.children));
      default:
        return '';
    }
  });
}

// onToggleTask(n) is called with the task's position (from the top of the note) when a box is ticked.
export function renderMarkdown(source, { onToggleTask } = {}) {
  const root = h('div', { class: 'md' });
  let task = -1;
  for (const b of parseMarkdown(source)) {
    if (/^h[1-3]$/.test(b.type))
      root.append(
        h(
          b.type === 'h1' ? 'h3' : b.type === 'h2' ? 'h4' : 'h5',
          { class: 'md-' + b.type },
          inline(b.children),
        ),
      );
    else if (b.type === 'p') root.append(h('p', {}, inline(b.children)));
    else if (b.type === 'quote') root.append(h('blockquote', {}, inline(b.children)));
    else if (b.type === 'hr') root.append(h('hr'));
    else if (b.type === 'ul' || b.type === 'ol')
      root.append(
        h(
          b.type,
          {},
          b.items.map(i => h('li', {}, inline(i.children))),
        ),
      );
    else if (b.type === 'tasks') {
      root.append(
        h(
          'ul',
          { class: 'md-tasks' },
          b.items.map(i => {
            task += 1;
            const n = task;
            return h(
              'li',
              {},
              h(
                'label',
                {},
                h('input', {
                  type: 'checkbox',
                  checked: i.done,
                  disabled: !onToggleTask,
                  onchange: () => onToggleTask?.(n),
                }),
                h('span', { class: i.done ? 'done' : '' }, inline(i.children)),
              ),
            );
          }),
        ),
      );
    }
  }
  return root;
}
