// B5-076: classes with a substitute lead whose substitution record is missing, whose substitute is not an active trainer, or who is the lead anyway.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'substitution-consistency',
  code: 'B5-076',
  group: 'quality2',
  order: 407,
  who: ['admin'],
  name: 'Substitution consistency: substitute leads that do not add up',
  summary:
    'For every class with a substitute lead: there must be a substitution record naming that person, the person must be an active trainer, and must differ from the original lead. Any failure is listed so a class is never taught by someone without proper access.',
  actions: [
    get(
      'Scan',
      '/api/v1/b5/quality/substitution',
      tbl('rows', 'title|Class', 'at|Planned|time', 'substitute|Substitute', 'problem|Problem'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/quality/substitution', { need: 'admin' }, r => {
      const rows = [];
      for (const s of ctx.db.t('sessions').where(s => s.substituteLeadId)) {
        const k = ctx.kit.cls(s);
        const u = ctx.db.t('users').get(s.substituteLeadId);
        const add = p =>
          rows.push({
            title: k?.title,
            at: s.plannedStart,
            substitute: ctx.kit.userName(s.substituteLeadId),
            problem: p,
          });
        if (
          !ctx.db.t('substitutions').find(x => x.sessionId === s.id && x.substituteId === s.substituteLeadId)
        )
          add('no substitution record');
        if (!u || !u.active) add('substitute account missing or inactive');
        else if (u.role !== 'trainer') add(`substitute is a ${u.role}, not a trainer`);
        if (k && k.leadId === s.substituteLeadId) add('substitute is the original lead');
      }
      return { rows, count: rows.length };
    });
  },
});
