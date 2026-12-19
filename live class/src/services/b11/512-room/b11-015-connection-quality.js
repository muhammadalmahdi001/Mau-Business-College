// B11-015: connection quality: a score, a mean-opinion estimate and a four-level tier from round-trip time, loss, jitter and bitrate (LC-114).
import { multi, sget, b11t } from '../../../lib/b11.js';
import { qualityScore } from '../../../../frontend/js/shared/room.js';
export default multi({
  id: 'connection-quality',
  code: 'B11-015',
  group: 'room11',
  order: 4115,
  who: ['trainer', 'admin', 'student'],
  st: 'K',
  live: 'live/b11-connection.js',
  limit:
    'TEST IN BROWSER: the bars next to each tile must follow a real call (RTCPeerConnection.getStats) and drop when the network is throttled in the browser tools.',
  closes: {
    'LC-114': [
      'K',
      'Quality score, tier and the room-wide view for the trainer are built and tested; the statistics come from RTCPeerConnection.getStats in a browser',
    ],
  },
  name: 'Connection quality score from delay, loss, jitter and bitrate',
  summary:
    'Browsers report round-trip time, loss, jitter and bitrate every ten seconds. The server turns them into a 0-100 score, an estimated call-quality grade (MOS) and four bars, keeps the last readings, and shows the trainer who is struggling.',
  actions: [
    sget(
      'Who has a weak connection',
      '/api/v1/sessions/:sid/b11/quality',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Person' },
          { key: 'tier', label: 'Quality' },
          { key: 'score', label: 'Score' },
          { key: 'mos', label: 'MOS' },
        ],
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route('POST', '/api/v1/sessions/:sid/b11/quality', { need: 'member' }, r => {
      const b = ctx.validate(r.body, {
        rttMs: 'num:0..60000',
        lossPct: 'num:0..100',
        jitterMs: 'num:0..60000?',
        kbps: 'num:0..100000?',
      });
      const q = qualityScore({
        rttMs: b.rttMs,
        lossPct: b.lossPct,
        jitterMs: b.jitterMs ?? 0,
        kbps: b.kbps ?? null,
      });
      const rows = T('quality_latest');
      const cur = rows.find(x => x.sid === r.session.id && x.userId === r.user.id);
      const rec = {
        sid: r.session.id,
        userId: r.user.id,
        ...q,
        rttMs: b.rttMs,
        lossPct: b.lossPct,
        ts: Date.now(),
      };
      if (cur) rows.update(cur.id, rec);
      else rows.insert(rec);
      if (!cur || cur.tier !== q.tier)
        ctx.rt.publish(r.session.id, 'quality.tier', { userId: r.user.id, tier: q.tier, bars: q.bars });
      return { result: q };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b11/quality', { need: 'staff' }, r => {
      const rows = T('quality_latest')
        .where(x => x.sid === r.session.id && Date.now() - x.ts < 120000)
        .sort((a, b) => a.score - b.score)
        .map(x => ({
          userId: x.userId,
          name: ctx.kit.userName(x.userId),
          tier: x.tier,
          score: x.score,
          mos: x.mos,
          rttMs: x.rttMs,
          lossPct: x.lossPct,
        }));
      return { result: { rows, weak: rows.filter(x => ['poor', 'bad'].includes(x.tier)).length } };
    });
  },
});
