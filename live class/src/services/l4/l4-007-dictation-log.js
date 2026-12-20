// L4-007: the dictation record. What the trainer speaks onto the board is kept as a timed transcript of the lesson (separate from
// the video), so a learner who missed a minute, or a trainer writing the lesson report, can read what was said and written.
import { l4Service } from '../../lib/l4.js';

export default l4Service({
  id: 'l4-dictation-log',
  code: 'L4-007',
  order: 7207,
  text: 'Dictation record: speech written to the board is kept as a timed lesson transcript, readable by staff and, when released, by learners',
  routes(ctx, T) {
    const MAX = 3000;
    ctx.route('POST', '/api/v1/sessions/:sid/l4/dictation', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        text: 'str:1..600',
        lang: 'enum:en|sw?',
        how: 'enum:text|formula|command?',
        page: 'str:1..20?',
      });
      if (T('dictation').count(x => x.sessionId === r.session.id) >= MAX)
        throw new ctx.HttpError(413, 'transcript_full');
      const row = T('dictation').insert({
        sessionId: r.session.id,
        userId: r.user.id,
        text: b.text,
        lang: b.lang || 'en',
        how: b.how || 'text',
        page: b.page || null,
        ts: Date.now(),
      });
      return { id: row.id };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l4/dictation', { need: 'member' }, r => {
      const staff = ctx.rbac.isStaff(r);
      const rel = ctx.sstate(r.session.id, 'l4_dictation_release', () => ({ released: false }));
      if (!staff && !rel.released) throw new ctx.HttpError(403, 'transcript_not_released');
      const rows = T('dictation')
        .where(x => x.sessionId === r.session.id)
        .sort((a, b) => a.ts - b.ts);
      return {
        released: rel.released,
        lines: rows.map(x => ({ id: x.id, text: x.text, how: x.how, page: x.page, ts: x.ts })),
      };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/l4/dictation/release', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { released: 'bool' });
      ctx.sstate(r.session.id, 'l4_dictation_release', () => ({ released: false })).released = b.released;
      ctx.save();
      return { released: b.released };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l4/dictation.txt', { need: 'teaching' }, r => {
      const rows = T('dictation')
        .where(x => x.sessionId === r.session.id)
        .sort((a, b) => a.ts - b.ts);
      const t0 = r.session.startedAt || (rows[0]?.ts ?? 0);
      const mm = ms => {
        const s = Math.max(0, Math.round((ms - t0) / 1000));
        return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      };
      return {
        __raw: {
          body: rows.map(x => `[${mm(x.ts)}] ${x.text}`).join('\n') + '\n',
          headers: {
            'content-type': 'text/plain; charset=utf-8',
            'content-disposition': 'attachment; filename="board-dictation.txt"',
          },
        },
      };
    });
  },
});
