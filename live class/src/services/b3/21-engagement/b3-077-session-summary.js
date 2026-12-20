// B3-077: extractive summary of a class: the highest-scoring sentences (term-frequency scoring with a position bonus) from captions when available, otherwise trainer chat and shared notes. Not generated text.
import { text } from '../../../core/kit.js';
export default {
  id: 'session-summary',
  order: 144.1,
  group: 'engagement',
  codes: {
    'B3-077': [
      'B',
      'Session summary: extractive sentence selection from captions, trainer chat and shared notes, plus agenda and outcomes covered',
    ],
  },
  ui: {
    scope: 'session',
    who: ['staff', 'student'],
    title: 'Class summary',
    summary:
      'Picks the most informative existing sentences; it does not write new text or interpret meaning. Students see it after the class ends. Sources used are listed.',
    actions: [
      {
        id: 'run',
        label: 'Summarise',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/summary',
        fields: [{ name: 'sentences', label: 'Sentences', type: 'number', default: 5, optional: true }],
        render: { type: 'text', path: 'summary' },
        note: 'sources',
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b3/summary', { need: 'access' }, r => {
      const staff = ctx.kit.isStaffRel(r.access.relation) || r.access.relation === 'assessor';
      if (!staff && r.session.status !== 'ended') throw new ctx.HttpError(409, 'available_after_class');
      const b = ctx.validate(r.query, { sentences: 'int:1..12?' });
      const sid = r.session.id;
      const src = [];
      let pool = [];
      const caps = ctx.db
        .t('captions')
        .where(c => ctx.db.t('recordings').get(c.recordingId)?.sessionId === sid);
      if (caps.length) {
        src.push('captions');
        pool.push(
          ...caps
            .flatMap(c => c.cues.map(x => x.text || x.t || ''))
            .join(' ')
            .split(/(?<=[.!?])\s+/),
        );
      }
      const notes = ctx.db.t('sstate').get(sid + ':sharednotes')?.v.text;
      if (notes) {
        src.push('shared notes');
        pool.push(...text.sentences(notes));
      }
      const chat = ctx.db
        .t('chat')
        .where(
          c =>
            c.sessionId === sid &&
            !c.deleted &&
            ['lead', 'co', 'admin'].includes(c.role) &&
            !['private'].includes(c.kind),
        )
        .map(c => c.text);
      if (chat.length) {
        src.push('trainer chat');
        pool.push(...chat.flatMap(text.sentences));
      }
      pool = pool.map(x => String(x).trim()).filter(x => x.split(/\s+/).length >= 5);
      if (!pool.length)
        return {
          summary: 'There is not enough recorded text (captions, notes, trainer chat) to summarise.',
          sources: 'none',
        };
      const f = text.freq(pool.flatMap(x => text.tokens(x)));
      const max = Math.max(...f.values());
      const scored = pool.map((s, i) => {
        const t = text.tokens(s);
        return {
          s,
          i,
          v:
            (t.reduce((a, w) => a + (f.get(w) || 0) / max, 0) / Math.sqrt(t.length || 1)) *
            (1 + (i < 3 ? 0.15 : 0)),
        };
      });
      const pick = scored
        .sort((a, c) => c.v - a.v)
        .slice(0, b.sentences || 5)
        .sort((a, c) => a.i - c.i)
        .map(x => x.s);
      const ag =
        ctx.db
          .t('sstate')
          .get(sid + ':agenda')
          ?.v.items.filter(x => x.done)
          .map(x => x.title) || [];
      const oc =
        ctx.db
          .t('sstate')
          .get(sid + ':outcomes')
          ?.v.done.map(i => r.cls.outcomes[i])
          .filter(Boolean) || [];
      return {
        summary:
          pick.join(' ') +
          (ag.length ? `\n\nAgenda covered: ${ag.join('; ')}.` : '') +
          (oc.length ? `\nOutcomes ticked: ${oc.join('; ')}.` : ''),
        sources: 'Extractive from: ' + src.join(', '),
      };
    });
  },
};
