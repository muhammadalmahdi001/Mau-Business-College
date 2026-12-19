// B5-084: e-mail addresses and phone numbers typed into class titles, descriptions and material names, reported masked.
import { svc, get, tbl } from '../../../lib/b5.js';
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g,
  PHONE = /(?:\+254|\b0)[17]\d{8}\b/g;
const mask = s => (s.length <= 4 ? '****' : s.slice(0, 2) + '***' + s.slice(-2));
export default svc({
  id: 'pii-in-metadata-scan',
  code: 'B5-084',
  group: 'governance2',
  order: 425,
  who: ['admin', 'auditor'],
  name: 'PII in metadata: e-mails and phone numbers in titles and file names',
  summary:
    'Chat has its own scanner; this one covers fields that are shown to wide audiences or exported in reports: class titles, descriptions and material titles. Kenyan mobile numbers and e-mail addresses are reported masked (first two and last two characters only).',
  actions: [
    get(
      'Scan',
      '/api/v1/b5/governance/pii-metadata',
      tbl('rows', 'where|Where', 'title|Record', 'kind|Kind', 'sample|Masked sample'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/governance/pii-metadata',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const rows = [];
        const scan = (where, title, text) => {
          for (const [kind, re] of [
            ['e-mail', EMAIL],
            ['phone', PHONE],
          ])
            for (const m of String(text || '').matchAll(re))
              rows.push({
                where,
                title: String(title)
                  .replace(EMAIL, x => mask(x))
                  .replace(PHONE, x => mask(x))
                  .slice(0, 50),
                kind,
                sample: mask(m[0]),
              });
        };
        for (const k of ctx.db.t('classes').all()) {
          scan('class title', k.title, k.title);
          scan('class description', k.title, k.description);
        }
        for (const m of ctx.db.t('materials').all()) scan('material title', m.title, m.title);
        return { rows, count: rows.length };
      },
    );
  },
});
