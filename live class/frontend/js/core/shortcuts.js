// Global keyboard shortcuts and the help dialog that lists them. Shortcuts never fire while typing.
import { h } from './dom.js';
import { openDialog } from '../ui/modal.js';
import { button } from '../ui/button.js';
import { navigate } from './router.js';

const GO = {
  h: ['/', 'Home'],
  s: ['/schedule', 'Schedule'],
  a: ['/attendance', 'Attendance'],
  r: ['/replays', 'Replays'],
  n: ['/notifications', 'Notifications'],
  p: ['/account', 'Profile and privacy'],
};

export const SHORTCUTS = [
  ['/', 'Search classes and pages'],
  ['Ctrl K', 'Open the quick menu'],
  ['?', 'Show this list'],
  ['G then H', 'Go to Home'],
  ['G then S', 'Go to Schedule'],
  ['G then A', 'Go to Attendance'],
  ['G then R', 'Go to Replays'],
  ['G then N', 'Go to Notifications'],
  ['G then P', 'Go to Profile and privacy'],
  ['M', 'In a class: microphone on or off'],
  ['V', 'In a class: camera on or off'],
  ['H', 'In a class: raise or lower your hand'],
  ['C', 'In a class: open chat'],
  ['Esc', 'Close a dialog or menu'],
];

export function showShortcuts() {
  let dlg;
  dlg = openDialog({
    title: 'Keyboard shortcuts',
    body: h(
      'table',
      { class: 'kbd-table' },
      h(
        'tbody',
        {},
        SHORTCUTS.map(([k, d]) =>
          h(
            'tr',
            {},
            h(
              'td',
              {},
              k.split(' ').map(x => (x === 'then' ? ' then ' : h('kbd', {}, x))),
            ),
            h('td', {}, d),
          ),
        ),
      ),
    ),
    actions: [button('Close', { kind: 'primary', onclick: () => dlg.close() })],
  });
}

export function installShortcuts(onPalette) {
  let goPending = null;
  const typing = () =>
    /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) ||
    document.activeElement?.isContentEditable;
  const handler = e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      onPalette?.();
      return;
    }
    if (typing() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '?') {
      e.preventDefault();
      showShortcuts();
      return;
    }
    if (goPending) {
      const t = GO[e.key.toLowerCase()];
      clearTimeout(goPending);
      goPending = null;
      if (t) {
        e.preventDefault();
        navigate(t[0]);
      }
      return;
    }
    if (e.key.toLowerCase() === 'g' && !location.hash.startsWith('#/class/')) {
      goPending = setTimeout(() => {
        goPending = null;
      }, 1200);
    }
  };
  document.addEventListener('keydown', handler);
  return () => document.removeEventListener('keydown', handler);
}
