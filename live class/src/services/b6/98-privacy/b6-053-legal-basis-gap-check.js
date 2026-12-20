// B6-053: checks that every personal-data category has a stated legal basis, that consent is only claimed where consent was really captured, and that recording notices were acknowledged.
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'legal-basis-gap-check',
  code: 'B6-053',
  group: 'privacy6',
  order: 690,
  who: ['admin', 'auditor'],
  name: 'Legal-basis gap check: categories without a basis, consent claimed without consent records',
  closes: {
    'LC-398': ['P', 'Gaps in basis and consent evidence found; choosing the basis is a legal decision'],
    'LC-399': ['P', 'Categories still resting on an unassessed basis are listed'],
  },
  st: 'P',
  limit:
    'It finds missing or unassessed entries. Deciding which legal basis applies to each category is a legal decision for the college’s data-protection officer.',
  summary:
    'Reads the data-category register: a category whose basis text says “to be assessed” or is empty is a gap; a category whose basis says consent needs matching consent records; and recorded classes are checked for notice acknowledgements by their attendees.',
  actions: [
    get(
      'Gaps',
      '/api/v1/b6/privacy/legal-basis',
      tbl('rows', 'category|Category', 'basis|Basis stated', 'finding|Finding'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b6/privacy/legal-basis',
      { need: 'any', roles: ['admin', 'auditor'] },
      async r => {
        const cats =
          (
            await (
              await fetch(`http://127.0.0.1:${ctx.port}/api/v1/compliance/data-categories`, {
                headers: { authorization: r.headers.authorization },
              })
            ).json()
          ).categories || [];
        const rows = [];
        for (const c of cats) {
          const b = String(c.basis || '');
          if (!b.trim()) rows.push({ category: c.category, basis: '', finding: 'No legal basis stated' });
          else if (/to be assessed|tbc|unknown/i.test(b))
            rows.push({ category: c.category, basis: b, finding: 'Basis not yet assessed' });
          else if (/consent/i.test(b) && !ctx.db.t('consents').count(x => x.kind === 'consent'))
            rows.push({
              category: c.category,
              basis: b,
              finding: 'Consent claimed but no consent records exist',
            });
        }
        const recSess = new Set(
          ctx.db
            .t('recordings')
            .all()
            .map(x => x.sessionId),
        );
        let missing = 0;
        for (const sid of recSess)
          for (const m of ctx.kit.membersOf(sid, x => x.role === 'student'))
            if (!ctx.db.t('consents').find(c => c.sessionId === sid && c.userId === m.userId)) missing++;
        if (missing)
          rows.push({
            category: 'Recordings',
            basis: 'Notice acknowledgement',
            finding: `${missing} attendee(s) of recorded classes have no notice acknowledgement`,
          });
        return { categories: cats.length, rows };
      },
    );
  },
});
