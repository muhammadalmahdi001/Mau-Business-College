// B5-091: how much of the English string catalogue has a Kiswahili string that differs from the English one.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'translation-coverage',
  code: 'B5-091',
  group: 'comms3',
  order: 445,
  st: 'P',
  who: ['admin'],
  name: 'Translation coverage: untranslated catalogue keys',
  limit:
    'A key counts as untranslated when its Kiswahili text equals the English text (the catalogue serves English as the fallback and does not expose which keys are missing), so loan words and proper nouns that are identical in both languages are listed as untranslated and must be judged by a person.',
  summary:
    'Reads both language catalogues through the public catalogue route and reports coverage % and the keys whose Kiswahili text is identical to English, grouped by key prefix.',
  actions: [
    get(
      'Coverage',
      '/api/v1/b5/comms/translation-coverage',
      tbl('rows', 'prefix|Area', 'keys|Keys', 'same|Same as English', 'coveragePct|Coverage %'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const load = lang =>
      ctx.routeTable
        .find(x => x.method === 'GET' && x.p === '/api/v1/b3/i18n/:lang')
        ?.handler({ params: { lang } })?.strings || {};
    ctx.route('GET', '/api/v1/b5/comms/translation-coverage', { need: 'admin' }, r => {
      const en = load('en'),
        sw = load('sw');
      const g = new Map();
      const same = [];
      for (const k of Object.keys(en)) {
        const p = k.split('.')[0];
        const x = g.get(p) || { keys: 0, same: 0 };
        x.keys++;
        if (sw[k] === undefined || sw[k] === en[k]) {
          x.same++;
          same.push(k);
        }
        g.set(p, x);
      }
      const keys = Object.keys(en).length;
      return {
        keys,
        untranslated: same.length,
        coveragePct: keys ? Math.round((1000 * (keys - same.length)) / keys) / 10 : null,
        rows: [...g]
          .map(([prefix, x]) => ({
            prefix,
            keys: x.keys,
            same: x.same,
            coveragePct: Math.round((1000 * (x.keys - x.same)) / x.keys) / 10,
          }))
          .sort((a, b) => a.coveragePct - b.coveragePct),
        sameAsEnglish: same.slice(0, 80),
      };
    });
  },
});
