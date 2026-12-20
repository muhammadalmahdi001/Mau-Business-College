// B4-078: finds records pointing at sessions or users that no longer exist.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'orphan-reference-scanner',
  code: 'B4-078',
  group: 'quality',
  order: 314,
  who: ['admin'],
  name: 'Orphan reference scanner: rows pointing at missing sessions or users',
  summary:
    'For attendance, memberships, chat, polls, quizzes, quiz attempts, feedback, incidents and recordings: counts rows whose sessionId is not a session, and rows whose userId is not a user. Read-only; fix by restoring the parent or removing the rows through a migration.',
  actions: [
    get(
      'Scan',
      '/api/v1/b4/quality/orphans',
      tbl('tables', 'table|Table', 'rows|Rows', 'missingSession|Missing session', 'missingUser|Missing user'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const TABLES = [
      'attendance',
      'memberships',
      'chat',
      'polls',
      'quizzes',
      'quiz_attempts',
      'feedback',
      'incidents',
      'recordings',
      'questions',
      'consents',
    ];
    ctx.route('GET', '/api/v1/b4/quality/orphans', { need: 'admin' }, r => {
      const S = ctx.db.t('sessions'),
        U = ctx.db.t('users');
      return {
        tables: TABLES.map(t => {
          let ms = 0,
            mu = 0,
            n = 0;
          for (const x of ctx.db.t(t).all()) {
            n++;
            if (x.sessionId && !S.get(x.sessionId)) ms++;
            const u = x.userId ?? x.reporter;
            if (u && !U.get(u)) mu++;
          }
          return { table: t, rows: n, missingSession: ms, missingUser: mu };
        }),
      };
    });
  },
});
