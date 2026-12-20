// B8-117: dark/light, reduced motion and more-contrast follow the device’s settings, with a saved override.
import { multi, sget, act, prefGet, prefSet } from '../../../lib/b8.js';
export default multi({
  id: 'media-pref-theme',
  code: 'B8-117',
  group: 'browser8',
  order: 1805,
  who: ['student', 'trainer', 'admin'],
  liveGlobal: 'live/b8-117-theme.js',
  name: 'Theme and motion preferences: follow the device, with an override that travels with you',
  summary:
    'After sign-in the page reads the device’s dark-mode, reduced-motion and more-contrast settings and sets data-theme, data-motion and data-contrast on the page, with matching styles (dark colours, animations off, stronger borders). A saved choice of light, dark or follow-device overrides the device and is kept with the account. Changing the device setting while the page is open updates it live.',
  actions: [
    sget('My theme', '/api/v1/b8/browser/theme', { type: 'kv', path: 'result' }, { auto: true }),
    act(
      'set',
      'Save',
      'PUT',
      '/api/v1/b8/browser/theme',
      { type: 'kv', path: 'result' },
      {
        fields: [
          {
            name: 'theme',
            label: 'Theme',
            type: 'select',
            options: ['auto', 'light', 'dark'],
            default: 'auto',
          },
        ],
      },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b8/browser/theme', { need: 'any' }, r => ({
      result: prefGet(ctx, 'theme', r.user.id, { theme: 'auto' }),
    }));
    ctx.route('PUT', '/api/v1/b8/browser/theme', { need: 'any' }, r => {
      const b = ctx.validate(r.body, { theme: 'str:1..10' });
      if (!['auto', 'light', 'dark'].includes(b.theme))
        throw new ctx.HttpError(400, 'theme_must_be_auto_light_or_dark');
      return { result: prefSet(ctx, 'theme', r.user.id, { theme: b.theme }) };
    });
  },
});
