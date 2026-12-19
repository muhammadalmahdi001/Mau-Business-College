// B6-015: classifies every finished recording as hot, warm or cold from its age and its recent views, and totals the bytes in each tier.
import { svc, get, tbl, F } from '../../../lib/b6.js';
export default svc({
  id: 'recording-tier-planner',
  code: 'B6-015',
  group: 'storage6',
  order: 614,
  who: ['admin'],
  name: 'Recording tier planner: hot, warm and cold classification with bytes per tier',
  closes: { 'LC-272': ['P', 'Tiers computed; tier moves are done by B6-016 / B6-021'] },
  st: 'P',
  limit:
    'Lifecycle moves go to an encrypted archive on the same host (B6-016); there is no cloud storage class transition until an object-storage adapter (B6-109) is connected to a real bucket.',
  summary:
    'Hot = ended within the hot window or viewed in the last 30 days. Cold = older than the cold window with no views in 30 days. Everything else is warm. Legal-held classes are never listed as archive candidates.',
  actions: [
    get(
      'Plan',
      '/api/v1/b6/storage/tiers',
      tbl('rows', 'tier|Tier', 'recordings|Recordings', 'mb|Size (MB)', 'candidates|Archive candidates'),
      { fields: [F.num('hotDays', 'Hot window (days)', 30), F.num('coldDays', 'Cold after (days)', 180)] },
    ),
  ],
  init(ctx) {
    ctx.b6tier = (hot = 30, cold = 180) => {
      const now = Date.now();
      const out = { hot: [], warm: [], cold: [] };
      const recent = new Set(
        ctx.db
          .t('rec_views')
          .where(v => now - v.ts < 30 * 864e5)
          .map(v => v.recordingId),
      );
      for (const x of ctx.db.t('recordings').where(x => x.state === 'complete' && !x.archived)) {
        const s = ctx.db.t('sessions').get(x.sessionId);
        const age = (now - (s?.actualEnd || x.startedAt)) / 864e5;
        const held = !!ctx.db.t('legal_holds').find(h => h.sessionId === x.sessionId && !h.releasedAt);
        const t = age <= hot || recent.has(x.id) ? 'hot' : age >= cold ? 'cold' : 'warm';
        out[t].push({ id: x.id, bytes: x.bytes || 0, ageDays: Math.round(age), held });
      }
      return out;
    };
    ctx.route('GET', '/api/v1/b6/storage/tiers', { need: 'admin' }, r => {
      const b = ctx.validate(r.query, { hotDays: 'int:1..3650?', coldDays: 'int:2..3650?' });
      const t = ctx.b6tier(b.hotDays ?? 30, b.coldDays ?? 180);
      return {
        rows: Object.entries(t).map(([tier, l]) => ({
          tier,
          recordings: l.length,
          mb: Math.round((l.reduce((a, x) => a + x.bytes, 0) / 1048576) * 10) / 10,
          candidates: tier === 'cold' ? l.filter(x => !x.held).length : 0,
        })),
        cold: t.cold.slice(0, 100),
      };
    });
  },
});
