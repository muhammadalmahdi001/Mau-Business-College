// B6-080: autonomous: when an anonymous poll closes, the link between each response and the account that gave it is cut: the account id and receipt are replaced by a one-way random token and the aggregate is untouched.
import crypto from 'node:crypto';
import { autoSvc } from '../../../lib/b6.js';
export default autoSvc({
  id: 'anonymous-poll-unlinker',
  code: 'B6-080',
  group: 'sched6',
  order: 733,
  name: 'Anonymous poll unlinker: account link removed from responses once a poll closes',
  closes: {
    'LC-186': [
      'B',
      'Anonymous responses are unlinked from accounts after the poll closes; the dedupe key exists only while voting is open',
    ],
  },
  summary:
    'For every closed anonymous poll, each response’s anonKey, userId, receipt and clientToken are replaced with a random token. Results keep their counts; nobody, including administrators, can map a response back to an account afterwards. Each poll is unlinked once and audited.',
  def: {},
  everyMs: 60000,
  rows: 'rows',
  cols: [
    { key: 'title', label: 'Poll' },
    { key: 'responses', label: 'Responses' },
    { key: 'unlinkedAt', label: 'Unlinked', fmt: 'time' },
  ],
  run(ctx) {
    let polls = 0,
      rows = 0;
    for (const p of ctx.db
      .t('polls')
      .where(x => x.anonymous && ['closed', 'ended'].includes(x.status) && !x.unlinkedAt)) {
      for (const x of ctx.db.t('poll_responses').where(y => y.pollId === p.id)) {
        ctx.db.t('poll_responses').update(x.id, {
          anonKey: crypto.randomBytes(12).toString('hex'),
          userId: null,
          receipt: null,
          clientToken: null,
        });
        rows++;
      }
      ctx.db.t('polls').update(p.id, { unlinkedAt: Date.now() });
      ctx.audit.append({
        type: 'b6.poll.unlinked',
        sessionId: p.sessionId,
        actorId: 'system',
        actorRole: 'system',
        targetId: p.id,
        payload: { responses: ctx.db.t('poll_responses').count(y => y.pollId === p.id) },
      });
      polls++;
    }
    return { polls, rows };
  },
  extra: ctx => ({
    rows: ctx.db
      .t('polls')
      .where(x => x.anonymous && x.unlinkedAt)
      .slice(-30)
      .map(p => ({
        title: p.title,
        responses: ctx.db.t('poll_responses').count(y => y.pollId === p.id),
        unlinkedAt: p.unlinkedAt,
      })),
  }),
});
