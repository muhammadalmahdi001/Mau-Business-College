// B6-082: lists a person’s own poll and quiz submissions with the time and the ledger event that proves each one, so a student can show that an answer was received.
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'submission-proof-list',
  code: 'B6-082',
  group: 'learn6',
  order: 741,
  scope: 'global',
  who: ['any'],
  name: 'Submission proof list: my answers with the ledger event that proves receipt',
  closes: {
    'LC-480': ['B', 'Students can see proof of every submitted response, tied to a ledger event hash'],
  },
  summary:
    'For the signed-in person: every identified poll response and quiz attempt with the class, time, and the sequence number and hash of the matching ledger event. Anonymous polls are not listed (they are deliberately unlinked).',
  actions: [
    get(
      'My submissions',
      '/api/v1/b6/me/submissions',
      tbl('rows', 'kind|Kind', 'title|Title', 'at|Submitted|time', 'seq|Ledger seq', 'hash|Ledger hash'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/me/submissions', { need: 'any' }, r => {
      const ev = ctx.audit
        .read()
        .filter(
          e =>
            e.actorId === r.user.id &&
            /^(poll\.responded|poll\.submitted|quiz\.submitted|quiz\.attempt)/.test(e.type),
        );
      const rows = [];
      for (const x of ctx.db.t('poll_responses').where(y => y.userId === r.user.id)) {
        const p = ctx.db.t('polls').get(x.pollId);
        const e = ev.find(z => z.targetId === x.pollId || z.payload?.pollId === x.pollId);
        rows.push({
          kind: 'poll',
          title: p?.title,
          at: x.createdAt,
          seq: e?.seq ?? null,
          hash: e ? e.hash.slice(0, 16) : null,
        });
      }
      for (const a of ctx.db.t('quiz_attempts').where(y => y.userId === r.user.id && y.submittedAt)) {
        const q = ctx.db.t('quizzes').get(a.quizId);
        const e = ev.find(z => z.targetId === a.id || z.targetId === a.quizId);
        rows.push({
          kind: 'quiz',
          title: q?.title,
          at: a.submittedAt,
          seq: e?.seq ?? null,
          hash: e ? e.hash.slice(0, 16) : null,
        });
      }
      return { rows: rows.sort((a, b) => b.at - a.at) };
    });
  },
});
