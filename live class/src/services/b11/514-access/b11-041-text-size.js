// B11-041: adjustable text size: seven steps from 85% to 200%, remembered per person (LC-420).
import { multi, sget, prefs11 } from '../../../lib/b11.js';
import { TEXT_STEPS, stepText, snapText } from '../../../../frontend/js/shared/a11y.js';
export default multi({
  id: 'text-size',
  code: 'B11-041',
  group: 'access11',
  order: 4141,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-a11y.js',
  limit:
    'TEST IN BROWSER: A+ and A- must resize every screen without clipping or horizontal scrolling up to 200%, on a phone and a laptop, and be remembered after reload.',
  closes: {
    'LC-420': [
      'K',
      'Seven text-size steps, snapping and per-person memory are built and tested; the page reflow at 200% needs a browser',
    ],
  },
  name: 'Adjustable text size with seven remembered steps',
  summary:
    'The A+ / A- buttons move through 85, 100, 115, 130, 150, 175 and 200 percent; the step is remembered per person and applied before the page draws so it does not jump.',
  actions: [
    sget(
      'My text size',
      '/api/v1/b11/a11y/text-size',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin', 'trainer', 'student'] },
    ),
  ],
  routes(ctx) {
    const P = prefs11(ctx, 'text-size');
    const roles = ['admin', 'trainer', 'student'];
    ctx.route('GET', '/api/v1/b11/a11y/text-size', { need: 'any', roles }, r => ({
      result: { scale: P.get(r.user.id, { scale: 1 }).scale, steps: TEXT_STEPS },
    }));
    ctx.route('PUT', '/api/v1/b11/a11y/text-size', { need: 'any', roles }, r => {
      const b = ctx.validate(r.body, { scale: 'num?', step: 'int:-1..1?' });
      const cur = P.get(r.user.id, { scale: 1 }).scale;
      const next = b.step ? stepText(cur, b.step) : snapText(b.scale ?? 1);
      return { result: P.set(r.user.id, { scale: next }) };
    });
  },
});
