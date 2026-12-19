// B9-044: polls still open in a class that has ended, or open longer than N minutes in a live class — with a one-click close for the lead.
import { multi, sget, act, mine, clamp } from '../../../lib/b9.js';
const scan = (ctx, r, max) => {
  const out = [];
  for (const p of ctx.db.t('polls').where(p => p.status === 'open')) {
    const s = ctx.db.t('sessions').get(p.sessionId);
    if (!s || !mine(ctx, r, s)) continue;
    const age = Math.round((Date.now() - (p.openedAt || p.createdAt)) / 60000);
    if (['ended', 'archived', 'cancelled'].includes(s.status))
      out.push({ p, s, age, why: 'class ended, poll still open' });
    else if (s.status === 'live' && age > max) out.push({ p, s, age, why: `open for ${age} min` });
  }
  return out;
};
export default multi({
  id: 'poll-left-open',
  code: 'B9-044',
  group: 'live9',
  order: 2044,
  name: 'Poll left open: forgotten polls in ended or long-running classes',
  summary:
    'Lists polls whose status is still “open” although their class ended, or that have been open longer than the chosen minutes (default 15) in a live class. Closing uses the same status change as the poll panel, is written to the ledger and keeps every response already given.',
  actions: [
    sget(
      'Open polls',
      '/api/v1/b9/live/poll-left-open',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'title', label: 'Class' },
          { key: 'poll', label: 'Poll' },
          { key: 'ageMin', label: 'Open (min)' },
          { key: 'why', label: 'Why listed' },
        ],
        note: 'summary',
      },
      {
        auto: true,
        who: ['trainer', 'admin'],
        fields: [{ name: 'maxMin', label: 'Live limit (min)', type: 'number', default: 15, optional: true }],
      },
    ),
    act(
      'close',
      'Close them',
      'POST',
      '/api/v1/b9/live/poll-left-open/close',
      { type: 'kv', path: 'result' },
      { who: ['trainer', 'admin'], confirm: 'Close every listed poll?' },
    ),
  ],
  routes(ctx) {
    const R = { need: 'any', roles: ['trainer', 'admin'] };
    ctx.route('GET', '/api/v1/b9/live/poll-left-open', R, r => {
      const rows = scan(ctx, r, clamp(r.query.maxMin, 15, 1, 600)).map(x => ({
        title: ctx.kit.cls(x.s).title,
        poll: x.p.title,
        ageMin: x.age,
        why: x.why,
      }));
      return { rows, summary: `${rows.length} poll(s) left open.` };
    });
    ctx.route('POST', '/api/v1/b9/live/poll-left-open/close', R, r => {
      const b = ctx.validate(r.body || {}, { maxMin: 'int:1..600?' });
      let closed = 0;
      for (const x of scan(ctx, r, b.maxMin || 15)) {
        ctx.db.t('polls').update(x.p.id, { status: 'closed', closedAt: Date.now() });
        ctx.kit.audit(
          'poll.closed',
          { by: 'b9-044', pollId: x.p.id },
          { sessionId: x.s.id, actorId: r.user.id, actorRole: r.user.role, targetId: x.p.id },
        );
        closed++;
      }
      return { result: { closed } };
    });
  },
});
