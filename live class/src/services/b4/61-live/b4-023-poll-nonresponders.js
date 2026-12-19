// B4-023: per poll, who in the room did not answer, with a re-poll suggestion when response is low.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'poll-nonresponders',
  code: 'B4-023',
  group: 'live',
  order: 233,
  scope: 'session',
  who: ['staff'],
  name: 'Poll non-responders and response-rate gaps',
  summary:
    'For each poll of the class: answers ÷ students present now. For named polls it lists who has not answered; anonymous polls show counts only. Below 70% the tool suggests re-running the poll.',
  actions: [
    get(
      'Poll gaps',
      '/api/v1/sessions/:sid/b4/poll-gaps',
      tbl(
        'polls',
        'title|Poll',
        'status|Status',
        'answered|Answered',
        'eligible|Present students',
        'ratePct|Response|pct',
        'missing|Not answered',
        'advice|Advice',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = n => ctx.db.t(n);
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/sessions/:sid/b4/poll-gaps', { need: 'staff' }, r => {
      const sid = r.session.id;
      const el = ctx.kit.membersOf(
        sid,
        m => m.role === 'student' && ['active', 'disconnected'].includes(m.state),
      );
      return {
        polls: T('polls')
          .where(p => p.sessionId === sid)
          .map(p => {
            const rs = T('poll_responses').where(x => x.pollId === p.id);
            const who = new Set(rs.map(x => x.userId || x.anonKey).filter(Boolean));
            const rate = el.length ? stats.pct(Math.min(who.size, el.length), el.length) : null;
            const missing = p.anonymous
              ? 'hidden (anonymous poll)'
              : el
                  .filter(m => !who.has(m.userId))
                  .map(m => m.displayName)
                  .join(', ') || '—';
            return {
              title: p.title,
              status: p.status,
              answered: who.size,
              eligible: el.length,
              ratePct: rate,
              missing,
              advice: rate !== null && rate < 70 ? 'Low response: repeat or extend the poll' : 'OK',
            };
          }),
      };
    });
  },
});
