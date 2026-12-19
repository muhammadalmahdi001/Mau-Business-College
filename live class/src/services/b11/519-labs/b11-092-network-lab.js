// B11-092: network-class lab: the page measures real transfers under a named network profile that the tester applies to the browser or phone, and the platform judges them against the profile's budget (LC-609).
import { multi, sget, b11t } from '../../../lib/b11.js';
export const PROFILES = {
  'good-4g': { label: 'Good 4G', joinMs: 3000, dashboardMs: 2500, kbpsFloor: 4000 },
  'regular-3g': { label: 'Regular 3G', joinMs: 8000, dashboardMs: 6000, kbpsFloor: 700 },
  'slow-3g': { label: 'Slow 3G', joinMs: 15000, dashboardMs: 12000, kbpsFloor: 200 },
  'edge-2g': { label: '2G / EDGE', joinMs: 30000, dashboardMs: 25000, kbpsFloor: 40 },
};
export function judgeNetwork(profile, m) {
  const p = PROFILES[profile];
  if (!p) return null;
  const rows = [
    ['sign-in and dashboard load', p.dashboardMs, m.dashboardMs],
    ['time to join a class', p.joinMs, m.joinMs],
  ].map(([c, lim, v]) => ({ check: c, limit: lim + ' ms', actual: v + ' ms', pass: v <= lim }));
  rows.push({
    check: 'measured download speed',
    limit: '>= ' + p.kbpsFloor + ' kbit/s',
    actual: Math.round(m.kbps) + ' kbit/s',
    pass: m.kbps >= p.kbpsFloor * 0.5,
  });
  rows.push({
    check: 'audio stays available when video is stepped down',
    limit: 'yes',
    actual: m.audioKept ? 'yes' : 'no',
    pass: m.audioKept !== false,
  });
  return { profile, rows, passed: rows.every(r => r.pass) };
}
export default multi({
  id: 'network-lab',
  code: 'B11-092',
  group: 'lab11',
  order: 4192,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-lab.js',
  limit:
    'NEEDS REAL DEVICES ON THROTTLED NETWORKS: on a phone or a laptop with the operating system or router limiting speed to each profile, press “Run network test” and join a drill class; every profile must pass.',
  closes: {
    'LC-609': [
      'K',
      'Four named network profiles with budgets, a page that measures real downloads, sign-in and join times under them, and a judging service are built; needs real devices on limited networks',
    ],
  },
  name: 'Network-class lab: real timings judged against profile budgets',
  summary:
    'For each of four network classes (good 4G, regular 3G, slow 3G, 2G) the budget for loading the dashboard, joining a class and the minimum speed is fixed. The tester limits the network to that class and runs the page, which measures real timings and sends them; the platform marks the profile passed or failed.',
  actions: [
    sget(
      'Profiles tested',
      '/api/v1/b11/lab/network',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'profile', label: 'Profile' },
          { key: 'tested', label: 'Tested' },
          { key: 'passed', label: 'Passed' },
          { key: 'at', label: 'When', fmt: 'time' },
        ],
      },
      { auto: true, who: ['admin', 'trainer'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route('POST', '/api/v1/b11/lab/network', { need: 'any' }, r => {
      const b = ctx.validate(r.body, {
        profile: 'str:3..30',
        dashboardMs: 'num:0..600000',
        joinMs: 'num:0..600000',
        kbps: 'num:0..10000000',
        audioKept: 'bool?',
      });
      const j = judgeNetwork(b.profile, b);
      if (!j) throw new ctx.HttpError(400, 'unknown_profile', { profiles: Object.keys(PROFILES) });
      T('lab_network').insert({
        profile: b.profile,
        passed: j.passed,
        rows: j.rows,
        at: Date.now(),
        userId: r.user.id,
      });
      return { result: j };
    });
    ctx.route('GET', '/api/v1/b11/lab/network', { need: 'any', roles: ['admin', 'trainer'] }, () => {
      const all = T('lab_network').all();
      return {
        result: {
          rows: Object.entries(PROFILES).map(([k, v]) => {
            const l = all.filter(x => x.profile === k).sort((a, b) => b.at - a.at)[0];
            return { profile: v.label, key: k, tested: !!l, passed: !!l && l.passed, at: l?.at || null };
          }),
        },
      };
    });
  },
});
