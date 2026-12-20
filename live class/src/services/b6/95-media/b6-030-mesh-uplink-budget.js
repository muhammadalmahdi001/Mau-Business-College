// B6-030: computes how much upstream a person needs in a full-mesh class (one copy of their video per peer) and compares it with the uplink measured for each person.
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'mesh-uplink-budget',
  code: 'B6-030',
  group: 'media6',
  order: 644,
  scope: 'session',
  who: ['staff'],
  name: 'Mesh uplink budget: required upstream per publisher against measured uplink',
  closes: { 'LC-128': ['B', 'Media limits derived from measured capacity and room size'] },
  summary:
    'In a mesh a publisher uploads (people − 1) copies. For every person who may publish video, the required upload at the current profile is compared with their median measured kbps; the recommended per-stream bitrate and the number of safe video publishers are returned.',
  actions: [
    get(
      'Budget',
      '/api/v1/sessions/:sid/b6/uplink-budget',
      tbl(
        'rows',
        'name|Person',
        'medianKbps|Measured kbps',
        'neededKbps|Needed kbps',
        'ok|Fits|bool',
        'advice|Advice',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const PROFILE = { good: 600, fair: 300, poor: 120 };
    ctx.route('GET', '/api/v1/sessions/:sid/b6/uplink-budget', { need: 'staff' }, r => {
      const sid = r.session.id;
      const mem = ctx.kit.membersOf(sid, m => m.state === 'active');
      const peers = Math.max(0, mem.length - 1);
      const q = ctx.db.t('quality').where(x => x.sessionId === sid);
      const rows = mem.map(m => {
        const ks = q
          .filter(x => x.userId === m.userId && Number.isFinite(x.kbps))
          .map(x => x.kbps)
          .sort((a, b) => a - b);
        const med = ks.length ? ks[ks.length >> 1] : null;
        const best =
          ['good', 'fair', 'poor'].find(t => med !== null && peers * PROFILE[t] <= med * 0.7) || null;
        const need = peers * PROFILE.fair;
        return {
          name: ctx.kit.userName(m.userId),
          medianKbps: med,
          neededKbps: need,
          ok: med === null ? null : need <= med * 0.7,
          advice: med === null ? 'No samples yet' : best ? `Can send at ${best} profile` : 'Audio only',
        };
      });
      const meds = rows
        .map(x => x.medianKbps)
        .filter(Number.isFinite)
        .sort((a, b) => a - b);
      const safePublishers = peers
        ? Math.max(1, Math.floor((meds.length ? meds[meds.length >> 1] * 0.7 : 0) / (peers * PROFILE.fair)))
        : null;
      return {
        rows,
        peers,
        recommendedStreamKbps: peers > 8 ? PROFILE.poor : peers > 4 ? PROFILE.fair : PROFILE.good,
        note: 'Mesh: upload per publisher = (people − 1) × stream bitrate; 70% of the measured uplink is treated as usable.',
        safeConcurrentVideoPublishers: safePublishers,
      };
    });
  },
});
