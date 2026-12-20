// B8-116: Alt+F hides the side column so the stage fills the window; the choice is remembered on the server for every device.
import { multi, sget, act, prefGet, prefSet } from '../../../lib/b8.js';
export default multi({
  id: 'focus-layout',
  code: 'B8-116',
  group: 'browser8',
  order: 1804,
  scope: 'session',
  who: ['student', 'trainer', 'admin'],
  live: 'live/b8-116-focus.js',
  name: 'Focus layout: stage-only view that remembers your choice',
  summary:
    'Alt+F toggles a stage-only layout (side panels hidden, nothing stopped: chat, hands and polls keep working and announce through the screen-reader channel). The choice is saved with your account, so it comes back on a phone or a second computer. A short notice is read to screen-reader users when it changes.',
  actions: [
    sget('My layout', '/api/v1/b8/browser/focus', { type: 'kv', path: 'result' }, { auto: true }),
    act(
      'set',
      'Save',
      'PUT',
      '/api/v1/b8/browser/focus',
      { type: 'kv', path: 'result' },
      { fields: [{ name: 'on', label: 'Stage only', type: 'checkbox' }] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b8/browser/focus', { need: 'any' }, r => ({
      result: prefGet(ctx, 'focus', r.user.id, { on: false }),
    }));
    ctx.route('PUT', '/api/v1/b8/browser/focus', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { on: 'bool' });
      return { result: prefSet(ctx, 'focus', r.user.id, { on: b.on }) };
    });
  },
});
