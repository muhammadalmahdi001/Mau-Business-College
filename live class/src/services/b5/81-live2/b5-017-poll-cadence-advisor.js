// B5-017: minutes since the last check for understanding (poll, quiz or answered question) with a prompt to run one when it has been too long.
import { svc, get, kv, lib } from '../../../lib/b5.js';
export default svc({
  id: 'poll-cadence-advisor',
  code: 'B5-017',
  group: 'live2',
  scope: 'session',
  order: 322,
  who: ['staff'],
  name: 'Poll cadence advisor: time since the last check for understanding',
  summary:
    'Finds the most recent poll, quiz or answered student question in this class and measures the gap to now. Past the limit (default 20 minutes) while students are active, it advises running a quick poll.',
  actions: [
    get('Advice', '/api/v1/sessions/:sid/b5/poll-cadence', kv(), {
      auto: true,
      fields: [{ name: 'limit', label: 'Limit (min)', type: 'number', default: 20, optional: true }],
    }),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route('GET', '/api/v1/sessions/:sid/b5/poll-cadence', { need: 'staff' }, r => {
      const limit = D.int(r.query.limit, 20, 3, 180);
      const sid = r.session.id;
      const T = n => ctx.db.t(n);
      const now = Date.now();
      const ev = [
        ...T('polls')
          .where(p => p.sessionId === sid)
          .map(p => ({ k: 'poll', t: p.createdAt })),
        ...T('quizzes')
          .where(q => q.sessionId === sid)
          .map(q => ({ k: 'quiz', t: q.createdAt })),
        ...T('questions')
          .where(q => q.sessionId === sid && q.status === 'answered')
          .map(q => ({
            k: 'answered question',
            t: q.answeredAt || T('b5_q_latency').find(x => x.qid === q.id)?.answeredAt || q.createdAt,
          })),
      ]
        .filter(x => x.t)
        .sort((a, b) => b.t - a.t);
      const start = D.sessionStart(r.session);
      const last = ev[0];
      const since = Math.round((now - (last?.t ?? start)) / 60000);
      const active = ctx.kit.membersOf(sid, m => m.role === 'student' && m.state === 'active').length;
      const over = r.session.status === 'live' && active > 0 && since >= limit;
      return {
        lastKind: last?.k || 'none yet',
        minutesSince: since,
        limit,
        studentsActive: active,
        advise: over
          ? `No check for understanding for ${since} min — run a one-question poll now.`
          : 'Cadence is fine.',
        due: over,
      };
    });
  },
});
