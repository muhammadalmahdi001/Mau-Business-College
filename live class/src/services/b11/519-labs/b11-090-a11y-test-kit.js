// B11-090: manual assistive-technology testing is planned, recorded and reported: screens against screen readers, keyboard and zoom (LC-607).
import { multi, sget, b11t } from '../../../lib/b11.js';
export const SCREENS = [
  'sign in',
  'pre-join test',
  'classroom',
  'chat',
  'polls and quizzes',
  'replay',
  'dashboard',
];
export const TECH = [
  'NVDA + Firefox',
  'JAWS + Chrome',
  'VoiceOver + Safari (Mac)',
  'VoiceOver + Safari (iPhone)',
  'TalkBack + Chrome (Android)',
  'Keyboard only',
  'Zoom 200%',
];
export function coverage(results) {
  const cells = SCREENS.flatMap(s => TECH.map(t => ({ screen: s, tech: t })));
  const latest = new Map();
  for (const r of results) {
    const k = r.screen + '|' + r.tech;
    if (!latest.has(k) || latest.get(k).at < r.at) latest.set(k, r);
  }
  const rows = cells.map(c => {
    const r = latest.get(c.screen + '|' + c.tech);
    return { ...c, state: r ? r.result : 'not tested', notes: r?.notes || '', tester: r?.tester || null };
  });
  const done = rows.filter(r => r.state !== 'not tested').length;
  return {
    total: rows.length,
    tested: done,
    passed: rows.filter(r => r.state === 'pass').length,
    failed: rows.filter(r => r.state === 'fail').length,
    percentTested: Math.round((100 * done) / rows.length),
    rows,
  };
}
export default multi({
  id: 'a11y-test-kit',
  code: 'B11-090',
  group: 'lab11',
  order: 4190,
  who: ['admin', 'auditor'],
  st: 'K',
  limit:
    'NEEDS PEOPLE AND ASSISTIVE TECHNOLOGY: have testers (ideally including screen-reader users) work through each cell with the real tool and record pass or fail with notes; the matrix must reach 100% tested with no failures before sign-off.',
  closes: {
    'LC-607': [
      'K',
      'The manual test plan (7 screens × 7 technologies = 49 cells), a recorder for results with notes and tester, and a coverage report are built; the testing itself is human work',
    ],
  },
  name: 'Assistive-technology test plan, recorder and coverage report',
  summary:
    'Lists every screen against every way of using the system without a mouse or at large size, lets a tester record pass or fail with notes for each cell, and reports how much is covered and what failed. The automated scans cover the rest; this covers what only a person with the real tool can judge.',
  actions: [
    sget(
      'Coverage',
      '/api/v1/b11/lab/a11y',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'screen', label: 'Screen' },
          { key: 'tech', label: 'Tool' },
          { key: 'state', label: 'Result' },
          { key: 'notes', label: 'Notes' },
        ],
      },
      { auto: true, who: ['admin', 'auditor'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route('GET', '/api/v1/b11/lab/a11y', { need: 'any', roles: ['admin', 'auditor'] }, () => ({
      result: coverage(T('a11y_results').all()),
    }));
    ctx.route('POST', '/api/v1/b11/lab/a11y', { need: 'any', roles: ['admin', 'auditor', 'trainer'] }, r => {
      const b = ctx.validate(r.body, {
        screen: 'str:2..40',
        tech: 'str:2..60',
        result: 'enum:pass|fail',
        notes: 'str:0..1000?',
      });
      if (!SCREENS.includes(b.screen) || !TECH.includes(b.tech)) throw new ctx.HttpError(400, 'not_in_plan');
      if (b.result === 'fail' && !(b.notes || '').trim())
        throw new ctx.HttpError(400, 'notes_required_for_failure');
      T('a11y_results').insert({
        screen: b.screen,
        tech: b.tech,
        result: b.result,
        notes: b.notes || '',
        tester: ctx.kit.userName(r.user.id),
        at: Date.now(),
      });
      ctx.log.audit(r, 'a11y.manual_result', { screen: b.screen, tech: b.tech, result: b.result });
      return { result: { recorded: true } };
    });
  },
});
