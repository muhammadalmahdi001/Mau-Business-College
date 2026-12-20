// B11-037: keyboard navigation: the browser scans every screen for focus problems, the server judges and keeps a worklist (LC-409).
import { multi, sget, b11t } from '../../../lib/b11.js';
import { focusAudit } from '../../../../frontend/js/shared/a11y.js';
export default multi({
  id: 'keyboard-audit',
  code: 'B11-037',
  group: 'access11',
  order: 4137,
  who: ['admin', 'trainer', 'student'],
  st: 'K',
  live: 'live/b11-a11y.js',
  limit:
    'TEST IN BROWSER: walk every screen with Tab, Shift+Tab, Enter, Space and the arrow keys only; the worklist must be empty, and a person using only the keyboard must complete a join, a poll and a replay.',
  closes: {
    'LC-409': [
      'K',
      'Focus-order judgement (positive tabindex, clickable but unreachable, removed outline, order mismatch) and the worklist are built and tested; the scan and the human walk-through need a browser',
    ],
  },
  name: 'Keyboard navigation audit: focus problems per screen',
  summary:
    'A scan of the page’s controls (tab index, role, click handlers, outline, position) is judged by the server: forced tab order, things only a mouse can click, vanished focus rings and focus that jumps up the page. The worklist is shared across screens so problems are fixed once.',
  actions: [
    sget(
      'Keyboard worklist',
      '/api/v1/b11/a11y/keyboard',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'screen', label: 'Screen' },
          { key: 'code', label: 'Problem' },
          { key: 'count', label: 'Times' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route(
      'POST',
      '/api/v1/b11/a11y/keyboard',
      { need: 'any', roles: ['admin', 'trainer', 'student'] },
      r => {
        const b = ctx.validate(r.body, { screen: 'str:1..80', nodes: 'arr:0..800' });
        const out = focusAudit(b.nodes);
        const by = {};
        for (const i of out.issues) by[i.code] = (by[i.code] || 0) + 1;
        const rows = T('keyboard_issues');
        for (const [code, n] of Object.entries(by)) {
          const cur = rows.find(x => x.screen === b.screen && x.code === code);
          if (cur) rows.update(cur.id, { count: n, ts: Date.now() });
          else rows.insert({ screen: b.screen, code, count: n, ts: Date.now() });
        }
        for (const x of rows.where(x => x.screen === b.screen && !by[x.code])) rows.remove(x.id);
        return { result: out };
      },
    );
    ctx.route('GET', '/api/v1/b11/a11y/keyboard', { need: 'admin' }, () => ({
      result: {
        rows: T('keyboard_issues')
          .all()
          .sort((a, b) => b.count - a.count),
      },
    }));
  },
});
