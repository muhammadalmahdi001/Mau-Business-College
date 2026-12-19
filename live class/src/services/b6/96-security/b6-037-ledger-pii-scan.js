// B6-037: scans the text stored in ledger events and logs for e-mail addresses, phone numbers and long id numbers, grouped by event type, with values masked.
import { svc, get, tbl } from '../../../lib/b6.js';
const PAT = {
  email: /[\w.+-]+@[\w-]+\.[\w.-]+/g,
  phone: /(?:\+?254|0)[17]\d{8}\b/g,
  longNumber: /\b\d{8,}\b/g,
};
export default svc({
  id: 'ledger-pii-scan',
  code: 'B6-037',
  group: 'security6',
  order: 656,
  who: ['admin', 'auditor'],
  name: 'Ledger PII scan: personal data in event payloads, by event type',
  closes: {
    'LC-395': ['P', 'Ledger payloads checked for e-mail, phone and id numbers; other stores need a person'],
  },
  st: 'P',
  limit:
    'Looks for three patterns (e-mail, Kenyan phone numbers, 8+ digit numbers) in ledger payloads only. Names, free text and other tables are not judged.',
  summary:
    'For every event type, counts events whose payload contains a match for each pattern, and shows one masked example. Use it to decide which events should log an id instead of a value.',
  actions: [
    get(
      'Scan',
      '/api/v1/b6/security/ledger-pii',
      tbl(
        'rows',
        'type|Event type|',
        'email|E-mail',
        'phone|Phone',
        'longNumber|Long number',
        'example|Masked example',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const mask = s => s.slice(0, 2) + '•'.repeat(Math.max(2, s.length - 4)) + s.slice(-2);
    ctx.route('GET', '/api/v1/b6/security/ledger-pii', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const by = new Map();
      for (const e of ctx.audit.read()) {
        const t = JSON.stringify(e.payload || {});
        for (const [k, re] of Object.entries(PAT)) {
          const m = t.match(re);
          if (m) {
            const x = by.get(e.type) || { type: e.type, email: 0, phone: 0, longNumber: 0, example: '' };
            x[k]++;
            x.example ||= mask(m[0]);
            by.set(e.type, x);
          }
        }
      }
      return {
        rows: [...by.values()].sort(
          (a, b) => b.email + b.phone + b.longNumber - (a.email + a.phone + a.longNumber),
        ),
        eventsScanned: ctx.audit.tip().seq,
      };
    });
  },
});
