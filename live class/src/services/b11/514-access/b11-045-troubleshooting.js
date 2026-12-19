// B11-045: connection troubleshooting hints ranked from what was actually measured (LC-426).
import { multi, sget } from '../../../lib/b11.js';
import { mediaSupport } from '../../../../frontend/js/shared/devices.js';
import { troubleshoot as tshoot } from '../../../../frontend/js/shared/room.js';
export default multi({
  id: 'troubleshooting',
  code: 'B11-045',
  group: 'access11',
  order: 4145,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-a11y.js',
  limit:
    'TEST IN BROWSER: block the microphone, unplug the network and throttle it in turn; the “Having trouble?” panel must show the matching top advice each time.',
  closes: {
    'LC-426': [
      'K',
      'Ranked hints from permissions, devices, support level, network and recent media failures are built and tested; the data collection and panel need a browser',
    ],
  },
  name: 'Having trouble? Ranked hints from what was measured',
  summary:
    'Takes the permission states, device counts, browser support level, network tier and recent media failures and returns the likely causes in order of how likely and how serious they are, each with the steps to try. Counts of top causes help the administrator see what is going wrong across the college.',
  actions: [
    sget(
      'What goes wrong most',
      '/api/v1/b11/troubleshoot/summary',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'code', label: 'Cause' },
          { key: 'count', label: 'People' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route(
      'POST',
      '/api/v1/b11/troubleshoot',
      { need: 'any', roles: ['admin', 'trainer', 'student'] },
      r => {
        const b = ctx.validate(r.body, {
          permission: 'obj?',
          caps: 'obj?',
          network: 'obj?',
          devices: 'obj?',
          events: 'arr:0..50?',
        });
        const support = b.caps ? { ...mediaSupport(b.caps), secure: !!b.caps.secure } : {};
        const hints = tshoot({
          permission: b.permission || {},
          support,
          network: b.network || {},
          devices: b.devices || {},
          events: b.events || [],
        });
        const top = hints[0];
        if (top && top.code !== 'no_problem_found')
          ctx.db.t('b11_trouble').insert({ userId: r.user.id, code: top.code, ts: Date.now() });
        return { result: { hints } };
      },
    );
    ctx.route('GET', '/api/v1/b11/troubleshoot/summary', { need: 'admin' }, () => {
      const by = {};
      for (const x of ctx.db.t('b11_trouble').all()) by[x.code] = (by[x.code] || 0) + 1;
      return {
        result: {
          rows: Object.entries(by)
            .map(([code, count]) => ({ code, count }))
            .sort((a, b) => b.count - a.count),
        },
      };
    });
  },
});
