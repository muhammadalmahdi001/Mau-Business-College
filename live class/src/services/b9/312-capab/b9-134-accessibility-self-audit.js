// B9-134: each browser scans its own screen for common accessibility faults and reports the counts; the server shows which screens and faults are worst (LC-607).
import { multi, sget, b9t, STAFF } from '../../../lib/b9.js';
export const CHECKS = [
  'imgNoAlt',
  'buttonNoName',
  'inputNoLabel',
  'positiveTabindex',
  'noMainLandmark',
  'headingSkips',
  'noLangAttr',
  'tinyTouchTargets',
];
export default multi({
  id: 'accessibility-self-audit',
  code: 'B9-134',
  group: 'cap9',
  order: 2134,
  who: ['student', 'trainer', 'admin'],
  st: 'B',
  liveGlobal: 'live/b9-134-a11y.js',
  closes: {
    'LC-607': [
      'P',
      'Automated DOM scan from real screens is aggregated per screen; manual assistive-technology testing remains to be done by people',
    ],
  },
  name: 'Accessibility self-audit: the app scans its own screens for common faults',
  summary:
    'After each screen settles, the browser checks it for images without alt text, buttons and links without a name, inputs without a label, positive tabindex values, a missing main landmark, skipped heading levels, a missing page language and touch targets under 24 px. Counts go to the server by screen name; staff and admins see each screen’s faults ranked, so fixes target the worst screens first. A passing scan is not a claim of accessibility: it finds only what a program can see.',
  actions: [
    sget(
      'Faults by screen',
      '/api/v1/b9/cap/a11y',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'screen', label: 'Screen' },
          { key: 'scans', label: 'Scans' },
          { key: 'faults', label: 'Faults (latest)' },
          { key: 'worst', label: 'Most common fault' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const T = () => b9t(ctx)('a11y');
    ctx.route('POST', '/api/v1/b9/cap/a11y', { need: 'any', status: 201 }, r => {
      const b = ctx.validate(r.body, { screen: 'str:1..80', counts: 'obj' });
      const counts = Object.fromEntries(
        CHECKS.map(k => [k, Math.max(0, Math.min(10000, Math.round(+b.counts[k] || 0)))]),
      );
      const prev = T().find(x => x.screen === b.screen && x.userId === r.user.id);
      const row = {
        screen: b.screen,
        userId: r.user.id,
        counts,
        total: Object.values(counts).reduce((a, c) => a + c, 0),
        scans: (prev?.scans || 0) + 1,
        at: Date.now(),
      };
      prev ? T().update(prev.id, row) : T().insert(row);
      return { total: row.total };
    });
    ctx.route('GET', '/api/v1/b9/cap/a11y', { need: 'any', roles: ['trainer', 'admin'] }, () => {
      const g = new Map();
      for (const x of T().all()) {
        const o = g.get(x.screen) || g.set(x.screen, { scans: 0, latest: x }).get(x.screen);
        o.scans += x.scans;
        if (x.at > o.latest.at) o.latest = x;
      }
      const rows = [...g]
        .map(([s, o]) => {
          const w = Object.entries(o.latest.counts).sort((a, b) => b[1] - a[1])[0];
          return {
            screen: s,
            scans: o.scans,
            faults: o.latest.total,
            worst: w && w[1] ? `${w[0]} ×${w[1]}` : '—',
          };
        })
        .sort((a, b) => b.faults - a.faults);
      return {
        rows,
        summary: `${rows.filter(x => x.faults).length} of ${rows.length} screen(s) have automated findings.`,
      };
    });
  },
});
