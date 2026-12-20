// L4-017: a poll becomes a chart. The results of a class poll are drawn on the board as a bar or pie chart, using the real counts.
import { l4Service, wbState, pushOps, newId } from '../../lib/l4.js';

export default l4Service({
  id: 'l4-poll-chart',
  code: 'L4-017',
  order: 7217,
  text: 'Poll to chart: class poll results drawn on the board as a bar or pie chart from the real counts',
  routes(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/l4/poll-chart', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        pollId: 'str:1..60',
        page: 'str:1..20',
        type: 'enum:bar|pie|line?',
        x: 'num?',
        y: 'num?',
      });
      const p = ctx.polls.get(r, b.pollId);
      if (!p.options?.length) throw new ctx.HttpError(422, 'poll_has_no_options');
      const rows = ctx.db.t('poll_responses').where(x => x.pollId === p.id);
      const counts = p.options.map(o => rows.filter(x => x.choices?.includes(o.id)).length);
      const s = wbState(ctx, r.session.id);
      const page = s.pages.find(q => q.id === b.page);
      if (!page) throw new ctx.HttpError(404, 'page_not_found');
      const id = newId('c');
      const labels = p.options.map(o => String(o.text).slice(0, 24)).slice(0, 24);
      pushOps(ctx, r, s, page, [
        {
          t: 'add',
          o: {
            id,
            k: 'chart',
            type: b.type || 'bar',
            labels,
            values: counts.slice(0, 24),
            title: String(p.title || 'Poll').slice(0, 60),
            x: b.x ?? 480,
            y: b.y ?? 290,
            bw: 460,
            bh: 320,
          },
        },
      ]);
      return { id, total: rows.length, counts };
    });
  },
});
