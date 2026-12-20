// B9-132: browsers report which features they have; the server turns that into a support matrix by browser family and version (LC-608).
import { multi, sget, b9t, STAFF } from '../../../lib/b9.js';
export const REQUIRED = [
  'webrtc',
  'mediaRecorder',
  'eventSource',
  'webCrypto',
  'indexedDb',
  'fetchStreams',
  'esModules',
];
export const family = ua => {
  const s = String(ua || '');
  let m;
  if ((m = /SamsungBrowser\/(\d+)/.exec(s))) return ['Samsung Internet', +m[1]];
  if ((m = /Edg(?:e|A|iOS)?\/(\d+)/.exec(s))) return ['Edge', +m[1]];
  if ((m = /(?:OPR|Opera)\/(\d+)/.exec(s))) return ['Opera', +m[1]];
  if ((m = /(?:Chrome|CriOS)\/(\d+)/.exec(s))) return ['Chrome', +m[1]];
  if ((m = /(?:Firefox|FxiOS)\/(\d+)/.exec(s))) return ['Firefox', +m[1]];
  if ((m = /Version\/(\d+)[\d.]* .*Safari/.exec(s))) return ['Safari', +m[1]];
  return ['Other', 0];
};
export default multi({
  id: 'browser-support-matrix',
  code: 'B9-132',
  group: 'cap9',
  order: 2132,
  who: ['student', 'trainer', 'admin'],
  st: 'B',
  liveGlobal: 'live/b9-132-support.js',
  closes: {
    'LC-608': [
      'P',
      'Feature reports from real browsers are grouped by family and version into a support matrix; the matrix is only as complete as the browsers that have actually reported',
    ],
  },
  name: 'Browser support matrix: which browsers your own users really have, and what they lack',
  summary:
    'Once per sign-in the browser tests for the features the platform needs (WebRTC, MediaRecorder, event streams, WebCrypto, IndexedDB, streaming fetch, ES modules) plus optional ones (screen capture, frame callbacks, service workers) and reports them with its user-agent string. The server groups reports by browser family and major version and shows how many people use each, which required features are missing and the share fully supported, so the supported-browser list comes from evidence, not guesswork.',
  actions: [
    sget(
      'Matrix',
      '/api/v1/b9/cap/browser-matrix',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'browser', label: 'Browser' },
          { key: 'people', label: 'People' },
          { key: 'fullPct', label: 'Fully supported (%)' },
          { key: 'missing', label: 'Missing required' },
          { key: 'optionalMissing', label: 'Missing optional' },
        ],
        note: 'summary',
      },
      { auto: true, who: STAFF },
    ),
  ],
  routes(ctx) {
    const T = () => b9t(ctx)('support');
    ctx.route('POST', '/api/v1/b9/cap/browser-matrix', { need: 'any', status: 201 }, r => {
      const b = ctx.validate(r.body, { ua: 'str:5..400', features: 'obj' });
      const feats = Object.fromEntries(
        Object.entries(b.features)
          .slice(0, 30)
          .map(([k, v]) => [String(k).slice(0, 30), !!v]),
      );
      const [fam, ver] = family(b.ua);
      const prev = T().find(x => x.userId === r.user.id && x.ua === b.ua);
      if (prev) T().update(prev.id, { features: feats });
      else T().insert({ userId: r.user.id, ua: b.ua, family: fam, version: ver, features: feats });
      const missing = REQUIRED.filter(k => !feats[k]);
      return { family: fam, version: ver, supported: !missing.length, missing };
    });
    ctx.route('GET', '/api/v1/b9/cap/browser-matrix', { need: 'any', roles: STAFF }, () => {
      const g = new Map();
      for (const x of T().all()) {
        const k = `${x.family} ${x.version}`;
        const o = g.get(k) || g.set(k, { users: new Set(), full: 0, miss: {}, opt: {} }).get(k);
        const was = o.users.has(x.userId);
        o.users.add(x.userId);
        if (was) continue;
        const m = REQUIRED.filter(f => !x.features[f]);
        if (!m.length) o.full++;
        for (const f of m) o.miss[f] = (o.miss[f] || 0) + 1;
        for (const [f, v] of Object.entries(x.features))
          if (!v && !REQUIRED.includes(f)) o.opt[f] = (o.opt[f] || 0) + 1;
      }
      const rows = [...g]
        .map(([k, o]) => ({
          browser: k,
          people: o.users.size,
          fullPct: Math.round((1000 * o.full) / o.users.size) / 10,
          missing:
            Object.entries(o.miss)
              .map(([f, n]) => `${f} ×${n}`)
              .join(', ') || '—',
          optionalMissing:
            Object.entries(o.opt)
              .map(([f, n]) => `${f} ×${n}`)
              .join(', ') || '—',
        }))
        .sort((a, b) => b.people - a.people);
      const tot = rows.reduce((a, x) => a + x.people, 0),
        full = rows.reduce((a, x) => a + (x.people * x.fullPct) / 100, 0);
      return {
        rows,
        summary: `${tot} person(s) reported; ${tot ? Math.round((1000 * full) / tot) / 10 : 0}% fully supported.`,
      };
    });
  },
});
