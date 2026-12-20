// B8-107: rows that point at a parent that no longer exists; optional non-destructive marking.
import { multi, sget, act } from '../../../lib/b8.js';
const LINKS = [
  ['attendance', 'sessionId', 'sessions'],
  ['memberships', 'sessionId', 'sessions'],
  ['chat', 'sessionId', 'sessions'],
  ['questions', 'sessionId', 'sessions'],
  ['polls', 'sessionId', 'sessions'],
  ['quizzes', 'sessionId', 'sessions'],
  ['materials', 'sessionId', 'sessions'],
  ['recordings', 'sessionId', 'sessions'],
  ['poll_responses', 'pollId', 'polls'],
  ['quiz_attempts', 'quizId', 'quizzes'],
  ['sessions', 'classId', 'classes'],
];
export const find = ctx =>
  LINKS.map(([table, field, parent]) => {
    const P = ctx.db.t(parent);
    const bad = ctx.db.t(table).where(x => x[field] && !P.get(x[field]));
    return {
      table,
      field,
      parent,
      orphans: bad.length,
      marked: bad.filter(x => x.orphanedAt).length,
      ids: bad.slice(0, 5).map(x => x.id),
    };
  }).filter(x => x.orphans);
export default multi({
  id: 'dangling-reference-repair',
  code: 'B8-107',
  group: 'ops8',
  order: 1709,
  who: ['admin'],
  name: 'Dangling reference repair: find rows whose parent is gone, and mark them',
  summary:
    'Checks eleven parent links (attendance, members, chat, questions, polls, quizzes, files and recordings to their session; poll answers to polls; quiz attempts to quizzes; sessions to classes) and counts rows whose parent is missing. “Mark” stamps those rows with orphanedAt (idempotent, nothing deleted, ledgered with counts) so reports can ignore them and an admin can review before any clean-up.',
  actions: [
    sget(
      'Dangling references',
      '/api/v1/b8/ops/dangling',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'table', label: 'Table' },
          { key: 'field', label: 'Field' },
          { key: 'parent', label: 'Missing parent in' },
          { key: 'orphans', label: 'Orphan rows' },
          { key: 'marked', label: 'Already marked' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'mark',
      'Mark orphans',
      'POST',
      '/api/v1/b8/ops/dangling/mark',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [], confirm: 'Stamp every orphan row with orphanedAt?' },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b8/ops/dangling', { need: 'admin' }, () => {
      const rows = find(ctx);
      return {
        rows,
        summary: `${rows.reduce((a, x) => a + x.orphans, 0)} orphan row(s) in ${rows.length} table(s).`,
      };
    });
    ctx.route('POST', '/api/v1/b8/ops/dangling/mark', { need: 'admin' }, r => {
      let n = 0;
      for (const [table, field, parent] of LINKS) {
        const P = ctx.db.t(parent);
        for (const x of ctx.db.t(table).where(x => x[field] && !P.get(x[field]) && !x.orphanedAt)) {
          ctx.db.t(table).update(x.id, { orphanedAt: Date.now() });
          n++;
        }
      }
      ctx.log.audit(r, 'b8.orphans_marked', { marked: n });
      return { result: { marked: n } };
    });
  },
});
