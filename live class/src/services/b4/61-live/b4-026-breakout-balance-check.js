// B4-026: audits the current breakout rooms for singletons, uneven sizes and rooms stacked with strong or weak students.
import { svc, get, tbl, lib } from '../../../lib/b4.js';
export default svc({
  id: 'breakout-balance-check',
  code: 'B4-026',
  group: 'live',
  order: 236,
  scope: 'session',
  who: ['staff'],
  name: 'Breakout balance check: size spread, singletons, ability stacking',
  summary:
    'For each breakout room: size, members’ mean attendance % and mean quiz % in earlier classes of the cohort. Flags rooms with one member, size spread over 1 across rooms, and rooms whose mean quiz % differs from the class mean by 15+ points.',
  actions: [
    get(
      'Check rooms',
      '/api/v1/sessions/:sid/b4/breakout-balance',
      tbl(
        'rooms',
        'room|Room',
        'size|Members',
        'attPct|Mean attendance|pct',
        'quizPct|Mean quiz|pct',
        'flags|Flags',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/sessions/:sid/b4/breakout-balance', { need: 'staff' }, r => {
      const rooms = (ctx.sstate(r.session.id, 'breakouts', { rooms: [] }).rooms || []).filter(
        x => x.members?.length,
      );
      ctx.kit.need(rooms.length, 409, 'no_breakout_rooms');
      const co = r.cls.cohortId;
      const M = ctx.kit.matrix({ cohortId: co });
      const Q = D.quizPct(M.sessions.map(s => s.id));
      const all = [...Q.values()].map(x => x.pct);
      const mq = all.length ? stats.mean(all) : null;
      const sizes = rooms.map(x => x.members.length);
      const spread = Math.max(...sizes) - Math.min(...sizes);
      return {
        sizeSpread: spread,
        rooms: rooms.map(x => {
          const att = x.members.map(u => M.rate(u).pct).filter(v => v !== null),
            q = x.members.map(u => Q.get(u)?.pct).filter(v => v !== undefined);
          const qp = q.length ? stats.mean(q) : null;
          const f = [];
          if (x.members.length === 1) f.push('single member');
          if (spread > 1 && x.members.length === Math.max(...sizes)) f.push('largest room');
          if (qp !== null && mq !== null && Math.abs(qp - mq) >= 15)
            f.push(qp > mq ? 'strong-heavy' : 'weak-heavy');
          return {
            room: x.name || x.id,
            size: x.members.length,
            attPct: att.length ? stats.round(stats.mean(att), 1) : null,
            quizPct: qp === null ? null : stats.round(qp, 1),
            flags: f.join(', ') || '—',
          };
        }),
      };
    });
  },
});
