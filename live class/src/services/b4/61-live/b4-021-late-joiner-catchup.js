// B4-021: tells a student who joined late what already happened (agenda done, polls opened, pinned notices, answered questions).
import { svc, get, tbl, kv } from '../../../lib/b4.js';
export default svc({
  id: 'late-joiner-catchup',
  code: 'B4-021',
  group: 'live',
  order: 231,
  scope: 'session',
  who: ['student', 'staff'],
  live: 'live/b4-021-catchup.js',
  name: 'Late-joiner catch-up card: what happened before you joined',
  summary:
    'Compares your admission time with the class start and lists agenda items already finished, polls opened before you came, announcements/pinned messages and answered questions with their answers. The class page shows it automatically when you are 3+ minutes late.',
  actions: [
    get(
      'What did I miss?',
      '/api/v1/sessions/:sid/b4/catchup',
      kv('card', { keys: ['missedMin', 'agendaDone', 'pollsMissed', 'noticesMissed', 'answeredMissed'] }),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = n => ctx.db.t(n);
    ctx.route('GET', '/api/v1/sessions/:sid/b4/catchup', { need: 'member' }, r => {
      const sid = r.session.id;
      const start = r.session.actualStart || r.session.plannedStart;
      const j = r.member.joinedAt || r.member.admittedAt || Date.now();
      const missedMin = Math.max(0, Math.round((j - start) / 60000));
      const ag = ctx.sstate(sid, 'agenda', { items: [], currentId: null });
      const polls = T('polls').where(p => p.sessionId === sid && p.createdAt < j);
      const notes = T('chat')
        .where(c => c.sessionId === sid && !c.deleted && c.ts < j && (c.kind === 'announce' || c.pinned))
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 5);
      const ans = T('questions')
        .where(q => q.sessionId === sid && q.status === 'answered' && q.createdAt < j && q.answer)
        .slice(0, 5);
      return {
        card: {
          missedMin,
          agendaDone:
            ag.items
              .filter(i => i.done)
              .map(i => i.title)
              .join('; ') || '—',
          pollsMissed: polls.map(p => p.title).join('; ') || '—',
          noticesMissed: notes.map(n => String(n.text).slice(0, 120)).join(' | ') || '—',
          answeredMissed:
            ans.map(q => `${String(q.text).slice(0, 60)} → ${String(q.answer).slice(0, 80)}`).join(' | ') ||
            '—',
        },
        showCard: missedMin >= 3,
        lists: {
          agendaDone: ag.items.filter(i => i.done).map(i => i.title),
          polls: polls.map(p => p.title),
          notices: notes.map(n => String(n.text).slice(0, 160)),
          answered: ans.map(q => ({ q: String(q.text).slice(0, 100), a: String(q.answer).slice(0, 160) })),
        },
      };
    });
  },
});
