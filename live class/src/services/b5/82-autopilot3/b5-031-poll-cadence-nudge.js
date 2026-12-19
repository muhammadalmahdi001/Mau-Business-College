// B5-031: autonomous: tells the lead once per time slot when a live class has gone too long without any check for understanding.
import { autoUi } from '../../../core/kit.js';
const DEF = { limitMin: 25, minStudents: 3 };
export default {
  id: 'poll-cadence-nudge',
  order: 341,
  group: 'autopilot3',
  codes: {
    'B5-031': [
      'B',
      'Poll cadence nudge: lead reminded when no poll, quiz or answered question for N minutes',
    ],
  },
  ui: autoUi('poll-cadence-nudge', {
    title: 'Poll cadence nudge',
    summary:
      'Every 2 minutes: for live classes with enough active students, if the newest poll, quiz or answered question is older than the limit (or none since the start), the lead gets one notification per limit-length slot.',
    def: DEF,
    labels: { limitMin: 'Limit (min)', minStudents: 'Min active students' },
    rows: 'due',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'since', label: 'Minutes since check' },
    ],
  }),
  init(ctx) {
    const T = n => ctx.db.t(n);
    const due = c => {
      const now = Date.now();
      const out = [];
      for (const s of ctx.kit.sessionsWhere(s => s.status === 'live' && s.actualStart)) {
        const active = ctx.kit.membersOf(s.id, m => m.role === 'student' && m.state === 'active').length;
        if (active < c.minStudents) continue;
        const ts = [
          ...T('polls')
            .where(p => p.sessionId === s.id)
            .map(p => p.createdAt),
          ...T('quizzes')
            .where(q => q.sessionId === s.id)
            .map(q => q.createdAt),
          ...T('questions')
            .where(q => q.sessionId === s.id && q.status === 'answered')
            .map(q => q.answeredAt || T('b5_q_latency').find(x => x.qid === q.id)?.answeredAt || q.createdAt),
        ];
        const last = Math.max(s.actualStart, ...ts);
        const since = Math.round((now - last) / 60000);
        if (since >= c.limitMin) out.push({ s, title: ctx.kit.cls(s).title, since });
      }
      return out;
    };
    ctx.kit.auto('poll-cadence-nudge', DEF, {
      ranges: { limitMin: '5..180', minStudents: '1..500' },
      title: 'Poll cadence nudge',
      every: [
        120000,
        c => {
          let sent = 0;
          for (const x of due(c))
            sent += ctx.notify([ctx.kit.leadIdOf(x.s)], {
              type: 'b5.poll_cadence',
              title: 'Time for a quick check?',
              body: `${x.since} minutes without a poll or quiz in ${x.title}. A one-question poll shows who is following.`,
              sessionId: x.s.id,
              dedupeKey: `b5pc:${x.s.id}:${Math.floor(Date.now() / (c.limitMin * 60000))}`,
            }).length;
          return { sent };
        },
      ],
      extra: (r, c) => ({
        due: due(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, ...x }) => x),
      }),
    });
  },
};
