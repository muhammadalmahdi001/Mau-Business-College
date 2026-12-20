// B3-079: candidate glossary terms for a class: acronyms and repeated uncommon words from captions, notes and trainer chat, each with an example sentence. Candidates only; definitions are for the trainer to write.
import { text } from '../../../core/kit.js';
export default {
  id: 'glossary-builder',
  order: 144.3,
  group: 'engagement',
  codes: {
    'B3-079': ['B', 'Glossary builder: acronyms and repeated technical-looking terms with example sentences'],
  },
  ui: {
    scope: 'session',
    who: ['staff'],
    title: 'Glossary candidates',
    summary:
      'Finds acronyms (2–6 capitals) and words of 6+ letters used at least twice that are not everyday words. It does not define anything; it saves the trainer the first pass.',
    actions: [
      {
        id: 'run',
        label: 'Find terms',
        method: 'GET',
        path: '/api/v1/sessions/:sid/glossary',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'terms',
          cols: [
            { key: 'term', label: 'Term' },
            { key: 'count', label: 'Uses' },
            { key: 'example', label: 'Example' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const COMMON = new Set(
      'because between through without another something anything everything different important example questions question students student trainer teacher please thanks together before after should would could really actually probably already working number things thing people class today tomorrow however whether'.split(
        ' ',
      ),
    );
    ctx.route('GET', '/api/v1/sessions/:sid/glossary', { need: 'staff' }, r => {
      const sid = r.session.id;
      const sents = [];
      const notes = ctx.db.t('sstate').get(sid + ':sharednotes')?.v.text;
      if (notes) sents.push(...text.sentences(notes));
      for (const c of ctx.db
        .t('chat')
        .where(
          c =>
            c.sessionId === sid &&
            !c.deleted &&
            c.kind !== 'private' &&
            ['lead', 'co', 'admin'].includes(c.role),
        ))
        sents.push(...text.sentences(c.text));
      for (const cp of ctx.db
        .t('captions')
        .where(c => ctx.db.t('recordings').get(c.recordingId)?.sessionId === sid))
        sents.push(...cp.cues.map(x => x.text || ''));
      const cnt = new Map(),
        ex = new Map();
      for (const s of sents) {
        for (const a of s.match(/\b[A-Z]{2,6}\b/g) || []) {
          cnt.set(a, (cnt.get(a) || 0) + 1);
          if (!ex.has(a)) ex.set(a, s);
        }
        for (const w of text.tokens(s))
          if (w.length >= 6 && !COMMON.has(w)) {
            cnt.set(w, (cnt.get(w) || 0) + 1);
            if (!ex.has(w)) ex.set(w, s);
          }
      }
      return {
        terms: [...cnt]
          .filter(([t, n]) => n >= 2)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 25)
          .map(([term, count]) => ({ term, count, example: text.cap(ex.get(term), 140) })),
      };
    });
  },
};
