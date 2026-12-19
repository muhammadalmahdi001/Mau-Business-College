// B9-080: the key-value table grouped by key prefix: how many keys and how many KB each family holds.
import { rpt, round } from '../../../lib/b9.js';
export default rpt({
  id: 'kv-footprint',
  code: 'B9-080',
  group: 'ops9',
  order: 2080,
  who: ['admin'],
  path: '/api/v1/b9/ops/kv-footprint',
  name: 'KV footprint: which settings and caches take the space in the key-value store',
  summary:
    'Keys are grouped by the text before the first colon (or the whole key). Each group shows key count, total KB and the largest key. Caches stored as keys that only ever grow (per-user preferences, per-session snapshots) show up here first.',
  cols: [
    { key: 'prefix', label: 'Prefix' },
    { key: 'keys', label: 'Keys' },
    { key: 'kb', label: 'KB' },
    { key: 'largest', label: 'Largest key' },
    { key: 'largestKb', label: 'Largest (KB)' },
  ],
  run(ctx) {
    const m = new Map();
    for (const k of ctx.db.t('kv').all()) {
      const p = String(k.id).split(':')[0];
      const l = JSON.stringify(k.v ?? null).length;
      const o = m.get(p) || m.set(p, { n: 0, b: 0, big: '', bb: 0 }).get(p);
      o.n++;
      o.b += l;
      if (l > o.bb) {
        o.bb = l;
        o.big = k.id;
      }
    }
    const rows = [...m]
      .map(([p, o]) => ({
        prefix: p,
        keys: o.n,
        kb: round(o.b / 1024, 1),
        largest: o.big,
        largestKb: round(o.bb / 1024, 1),
      }))
      .sort((a, b) => b.kb - a.kb);
    return {
      rows,
      summary: `${rows.length} key family(ies), ${round(
        rows.reduce((a, x) => a + x.kb, 0),
        1,
      )} KB.`,
    };
  },
});
