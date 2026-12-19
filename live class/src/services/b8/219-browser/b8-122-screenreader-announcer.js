// B8-122: new chat messages are announced to screen readers as one batched sentence instead of one interruption per message.
import { multi, sget, act, prefGet, prefSet } from '../../../lib/b8.js';
export default multi({
  id: 'screenreader-announcer',
  code: 'B8-122',
  group: 'browser8',
  order: 1810,
  scope: 'session',
  who: ['student', 'trainer', 'admin'],
  live: 'live/b8-122-announcer.js',
  name: 'Screen-reader announcer: batched “3 new chat messages” instead of constant interruptions',
  summary:
    'Messages from other people are counted and announced in the polite live region as one sentence (“3 new chat messages”) every N seconds (default 10, your own choice from 3 to 60) and only when there is something new. Your own messages are never announced. The setting, and an on/off switch, are saved with your account.',
  actions: [
    sget(
      'My announcer settings',
      '/api/v1/b8/browser/announcer',
      { type: 'kv', path: 'result' },
      { auto: true },
    ),
    act(
      'set',
      'Save',
      'PUT',
      '/api/v1/b8/browser/announcer',
      { type: 'kv', path: 'result' },
      {
        fields: [
          { name: 'on', label: 'Announce chat', type: 'checkbox', default: true },
          { name: 'intervalSec', label: 'Every (seconds)', type: 'number', default: 10 },
        ],
      },
    ),
  ],
  routes(ctx) {
    const D = { on: true, intervalSec: 10 };
    ctx.route('GET', '/api/v1/b8/browser/announcer', { need: 'any' }, r => ({
      result: prefGet(ctx, 'announcer', r.user.id, D),
    }));
    ctx.route('PUT', '/api/v1/b8/browser/announcer', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { on: 'bool', intervalSec: 'int:3..60' });
      return { result: prefSet(ctx, 'announcer', r.user.id, b) };
    });
  },
});
