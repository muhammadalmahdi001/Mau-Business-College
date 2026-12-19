// Opens the shortcuts help when a learner presses "?" anywhere outside a text box.
import { h } from '../core/dom.js';
import { messageDialog } from '../ui/modal.js';
import { lt } from './i18n.js';
import { forRoute, grouped, isHelpKey } from './lib/shortcuts.js';

let handler = null;

export function showShortcuts() {
  const groups = grouped(forRoute(location.hash));
  messageDialog({
    title: lt('Keyboard shortcuts'),
    closeLabel: lt('Close'),
    body: h(
      'div',
      { class: 'stack' },
      groups.map(g =>
        h(
          'section',
          {},
          h('h3', {}, lt(g.title)),
          h(
            'dl',
            { class: 'sc-list' },
            g.items.map(s => [
              h(
                'dt',
                {},
                s.keys.map((k, i) => [i ? ' ' : '', h('kbd', {}, k)]),
              ),
              h('dd', {}, lt(s.does)),
            ]),
          ),
        ),
      ),
    ),
  });
}

export function startShortcuts() {
  stopShortcuts();
  handler = e => {
    if (!isHelpKey(e)) return;
    e.preventDefault();
    showShortcuts();
  };
  document.addEventListener('keydown', handler);
  return stopShortcuts;
}

export function stopShortcuts() {
  if (handler) document.removeEventListener('keydown', handler);
  handler = null;
}
