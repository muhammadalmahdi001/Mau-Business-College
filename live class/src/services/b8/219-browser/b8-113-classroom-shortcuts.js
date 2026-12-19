// B8-113: keyboard shortcuts in the classroom (Alt+M mic, Alt+V camera, Alt+H raise hand, Alt+L lower hand, Alt+C chat, Alt+/ help).
import { multi, sget } from '../../../lib/b8.js';
export const BINDINGS = [
  { keys: 'Alt+M', action: 'toggle-mic', label: 'Mute or unmute your microphone' },
  { keys: 'Alt+V', action: 'toggle-cam', label: 'Turn your camera on or off' },
  { keys: 'Alt+H', action: 'raise-hand', label: 'Raise your hand' },
  { keys: 'Alt+L', action: 'lower-hand', label: 'Lower your hand' },
  { keys: 'Alt+C', action: 'focus-chat', label: 'Jump to the chat box' },
  { keys: 'Alt+/', action: 'help', label: 'Show or hide this list' },
];
export default multi({
  id: 'classroom-shortcuts',
  code: 'B8-113',
  group: 'browser8',
  order: 1801,
  scope: 'session',
  who: ['student', 'trainer', 'admin'],
  live: 'live/b8-113-shortcuts.js',
  name: 'Classroom keyboard shortcuts: mic, camera, hand and chat without the mouse',
  summary:
    'Alt-key shortcuts that click the same buttons the mouse uses, so they obey every rule (a locked microphone stays locked). Alt is used so ordinary typing in chat is never captured. Alt+/ shows the list; Escape closes it. The list comes from the server so the help text always matches the keys.',
  actions: [
    sget(
      'Shortcut list',
      '/api/v1/b8/browser/shortcuts',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'keys', label: 'Keys' },
          { key: 'label', label: 'Does' },
        ],
      },
      { auto: true },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b8/browser/shortcuts', { need: 'any' }, () => ({
      rows: BINDINGS,
      bindings: BINDINGS,
    }));
  },
});
