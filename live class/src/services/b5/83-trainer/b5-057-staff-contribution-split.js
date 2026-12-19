// B5-057: who on the teaching team did what in a class: messages, announcements, questions answered, polls created and screen-share minutes.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'staff-contribution-split',
  code: 'B5-057',
  group: 'trainer',
  scope: 'session',
  order: 369,
  who: ['staff'],
  name: 'Staff contribution split: lead vs co-trainers vs assessors',
  summary:
    'For each staff member with a role in the class: chat messages, announcements posted, student questions answered (from the latency ledger), polls created and minutes sharing the screen. Makes team-teaching workload visible.',
  actions: [
    get(
      'Split',
      '/api/v1/sessions/:sid/b5/contribution',
      tbl(
        'rows',
        'name|Staff',
        'role|Role',
        'messages|Messages',
        'announcements|Announcements',
        'answered|Questions answered',
        'polls|Polls created',
        'shareMin|Share min',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = n => ctx.db.t(n);
    ctx.route('GET', '/api/v1/sessions/:sid/b5/contribution', { need: 'staff' }, r => {
      const sid = r.session.id;
      const ids = ctx.kit.staffIdsOf(r.session);
      const end = r.session.actualEnd || Date.now();
      const rows = ids.map(u => {
        const ch = T('chat').where(c => c.sessionId === sid && c.userId === u && !c.deleted);
        const share = T('b5_share_ledger')
          .where(x => x.sessionId === sid && x.userId === u)
          .reduce((a, x) => a + ((x.endedAt || end) - x.startedAt) / 60000, 0);
        return {
          name: ctx.kit.userName(u),
          role:
            u === ctx.kit.leadIdOf(r.session) ? 'lead' : r.cls.coIds.includes(u) ? 'co-trainer' : 'assessor',
          messages: ch.filter(c => c.kind === 'msg').length,
          announcements: ch.filter(c => c.kind === 'announce').length,
          answered: T('b5_q_latency').count(x => x.sessionId === sid && x.answeredBy === u),
          polls: T('polls').count(p => p.sessionId === sid && p.createdBy === u),
          shareMin: Math.round(share * 10) / 10,
        };
      });
      return { rows };
    });
  },
});
