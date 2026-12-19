// B5-066: turns a student's own connection samples from recent classes into specific, rule-based advice (audio-only, wired, move closer, close other apps).
import { svc, get, kv } from '../../../lib/b5.js';
export default svc({
  id: 'connection-readiness-coach',
  code: 'B5-066',
  group: 'student',
  order: 387,
  who: ['student'],
  name: 'Connection coach: advice from my own recent quality samples',
  summary:
    'Uses your last 5 classes’ samples (round-trip time, packet loss, bandwidth, tier). Rules: median bandwidth under 250 kbps → low-bandwidth/audio-only; loss over 5% → wired or closer to the router; round trip over 300 ms → close other apps and downloads; over 40% poor samples → test before class. No samples means no advice.',
  actions: [get('My connection', '/api/v1/b5/student/connection-coach', kv(), { auto: true })],
  init(ctx) {
    const med = ctx.kit.stats.median;
    ctx.route('GET', '/api/v1/b5/student/connection-coach', { need: 'any', roles: ['student'] }, r => {
      const sess = ctx.kit
        .visibleSessions(r.user)
        .filter(s => s.status === 'ended')
        .sort((a, b) => b.plannedStart - a.plannedStart)
        .slice(0, 5)
        .map(s => s.id);
      const q = ctx.db.t('quality').where(x => x.userId === r.user.id && sess.includes(x.sessionId));
      if (!q.length) return { samples: 0, tips: [], note: 'No connection samples yet.' };
      const kbps = med(q.map(x => x.kbps)),
        loss = med(q.map(x => x.lossPct)),
        rtt = med(q.map(x => x.rttMs)),
        poor = Math.round((100 * q.filter(x => x.tier === 'poor').length) / q.length);
      const tips = [];
      if (kbps < 250)
        tips.push('Your bandwidth is low: switch on low-bandwidth or audio-only mode before joining.');
      if (loss > 5) tips.push('Packet loss is high: use a cable or sit closer to the router.');
      if (rtt > 300) tips.push('Delay is high: close downloads and other apps that use the network.');
      if (poor > 40) tips.push('Most samples were poor: run the device check 10 minutes before class.');
      if (!tips.length) tips.push('Your connection looks fine.');
      return {
        samples: q.length,
        medianKbps: Math.round(kbps),
        medianLossPct: Math.round(loss * 10) / 10,
        medianRttMs: Math.round(rtt),
        poorSharePct: poor,
        tips,
      };
    });
  },
});
