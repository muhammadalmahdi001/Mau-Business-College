// B11-016: network-disconnection warnings: staged messages and the seconds left before the seat is released (LC-115).
import { multi, sget } from '../../../lib/b11.js';
import { disconnectStage } from '../../../../frontend/js/shared/room.js';
export const policyFor = cls => {
  const seat = (cls?.policy?.reconnectGraceSec ?? 90) * 1000;
  return { grace: 3000, warn: 8000, urgent: 30000, seatRiskMs: seat };
};
export default multi({
  id: 'disconnect-warning',
  code: 'B11-016',
  group: 'room11',
  order: 4116,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-connection.js',
  limit:
    'TEST IN BROWSER: switch the browser to offline in its tools; the banner must move through the stages and announce each one to a screen reader, then clear on return.',
  closes: {
    'LC-115': [
      'K',
      'Stage thresholds from the class’s reconnect grace, server-measured offline time and the message text are built and tested; the banner and online/offline events need a browser',
    ],
  },
  name: 'Disconnection warnings in stages, tied to the seat-hold time',
  summary:
    'While online the page downloads the class’s thresholds, so that while offline it can show the right stage on its own clock: a short blip, a warning, an urgent message with the seconds left, and finally the notice that the seat may be given away.',
  actions: [
    sget(
      'My connection stage',
      '/api/v1/sessions/:sid/b11/connection-stage',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin', 'student'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b11/disconnect-policy', { need: 'access' }, r => ({
      result: policyFor(r.cls),
    }));
    ctx.route('GET', '/api/v1/sessions/:sid/b11/connection-stage', { need: 'access' }, r => {
      const m = ctx.seats.memberAny(r.session.id, r.user.id);
      const off = m?.state === 'disconnected' && m.disconnectedAt ? Date.now() - m.disconnectedAt : 0;
      return {
        result: { state: m?.state || 'none', offlineMs: off, ...disconnectStage(off, policyFor(r.cls)) },
      };
    });
  },
});
