// B5-055: which agenda segments drew the most student questions and votes, to show where the explanation was unclear.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'question-segment-hotspots',
  code: 'B5-055',
  group: 'trainer',
  scope: 'session',
  order: 367,
  who: ['staff'],
  name: 'Question hotspots: questions and votes per agenda segment',
  summary:
    'Groups the class’s student questions by the agenda segment they were attached to, with the segment’s title, counts of questions, votes and unanswered ones. Segments with the most questions per minute of planned time rank first.',
  actions: [
    get(
      'Hotspots',
      '/api/v1/sessions/:sid/b5/question-hotspots',
      tbl(
        'rows',
        'segment|Segment',
        'minutes|Planned min',
        'questions|Questions',
        'votes|Votes',
        'open|Unanswered',
        'perMin|Questions per min',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b5/question-hotspots', { need: 'staff' }, r => {
      const items = ctx.db.t('sstate').get(r.session.id + ':agenda')?.v?.items || [];
      const by = new Map();
      for (const q of ctx.db.t('questions').where(q => q.sessionId === r.session.id)) {
        const k = q.segmentId || '(none)';
        const x = by.get(k) || { questions: 0, votes: 0, open: 0 };
        x.questions++;
        x.votes += q.votes.length;
        if (q.status === 'open') x.open++;
        by.set(k, x);
      }
      const rows = [...by]
        .map(([k, x]) => {
          const it = items.find(i => i.id === k);
          const m = it ? +it.minutes || 0 : 0;
          return {
            segment: it ? it.title : k === '(none)' ? 'Not attached to a segment' : k,
            minutes: m || null,
            ...x,
            perMin: m ? Math.round((100 * x.questions) / m) / 100 : null,
          };
        })
        .sort((a, b) => (b.perMin ?? -1) - (a.perMin ?? -1) || b.questions - a.questions);
      return { rows, total: rows.reduce((a, x) => a + x.questions, 0) };
    });
  },
});
