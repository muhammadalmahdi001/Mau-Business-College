// B5-082: legal holds that came too late (the recording was already disposed) or sit on classes that never had a recording.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'legal-hold-gap-check',
  code: 'B5-082',
  group: 'governance2',
  order: 423,
  who: ['admin', 'auditor'],
  name: 'Legal-hold gap check: holds that protect nothing',
  summary:
    'For every active hold: lists the recordings of that class and their state. A hold whose recordings were all disposed before the hold was placed, or a class with no recording at all, is reported so the reason can be recorded and no one assumes evidence is preserved.',
  actions: [
    get(
      'Check',
      '/api/v1/b5/governance/hold-gaps',
      tbl(
        'rows',
        'title|Class',
        'placedAt|Hold placed|time',
        'recordings|Recordings',
        'disposed|Disposed',
        'finding|Finding',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/governance/hold-gaps', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const rows = [];
      for (const h of ctx.db.t('legal_holds').where(h => !h.releasedAt)) {
        const s = ctx.db.t('sessions').get(h.sessionId);
        const recs = ctx.db.t('recordings').where(x => x.sessionId === h.sessionId);
        const disp = recs.filter(x => x.state === 'disposed');
        const late =
          recs.length && disp.length === recs.length && disp.every(x => (x.disposedAt || 0) < h.createdAt);
        const finding = !recs.length
          ? 'class has no recording; hold covers chat and records only'
          : late
            ? 'every recording was disposed before the hold'
            : disp.length
              ? 'some recordings were disposed before the hold'
              : 'protected';
        rows.push({
          title: s ? ctx.kit.cls(s)?.title : '(class removed)',
          placedAt: h.createdAt,
          recordings: recs.length,
          disposed: disp.length,
          finding,
        });
      }
      return { rows, gaps: rows.filter(x => x.finding !== 'protected').length };
    });
  },
});
