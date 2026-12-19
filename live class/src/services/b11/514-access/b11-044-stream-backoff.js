// B11-044: intermittent connectivity: the event stream reconnects with a server-guided delay that spreads a crowd of returning browsers (LC-424).
import { multi, sget } from '../../../lib/b11.js';
import { backoffDelay } from '../../../../frontend/js/shared/room.js';
export const guidedDelay = (attempt, recentReturns, rng = Math.random) => {
  const base = backoffDelay(attempt, { base: 500, cap: 15000, jitter: 'full' }, rng);
  const crowd = Math.max(0, recentReturns - 20);
  const spread = Math.min(10000, crowd * 150);
  return base + Math.round(rng() * spread);
};
export default multi({
  id: 'stream-backoff',
  code: 'B11-044',
  group: 'access11',
  order: 4144,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-connection.js',
  limit:
    'TEST IN BROWSER: restart the server during a class with several browsers open; they must return spread over several seconds, not all at once, with no page reload.',
  closes: {
    'LC-424': [
      'K',
      'Exponential backoff with full jitter plus a crowd-spreading delay from the server’s own count of recent returns is built and tested; the browser’s stream reconnect needs real browsers',
    ],
  },
  name: 'Reconnect delay guided by the server to avoid a thundering herd',
  summary:
    'When the event stream drops, the page asks (or, if the server is down, uses the same formula locally) how long to wait. The delay grows with each attempt, is randomised, and gets longer when many browsers have just come back, so a server restart is not followed by a stampede.',
  actions: [
    sget(
      'Next delay',
      '/api/v1/b11/stream/backoff?attempt=3',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin', 'trainer', 'student'] },
    ),
  ],
  routes(ctx) {
    const returns = [];
    ctx.route(
      'GET',
      '/api/v1/b11/stream/backoff',
      { need: 'any', roles: ['admin', 'trainer', 'student'] },
      r => {
        const now = Date.now();
        while (returns.length && now - returns[0] > 10000) returns.shift();
        const attempt = Math.max(0, Math.min(30, Number(r.query.attempt) || 0));
        if (attempt === 0) returns.push(now);
        return {
          result: { delayMs: guidedDelay(attempt, returns.length), attempt, recentReturns: returns.length },
        };
      },
    );
  },
});
