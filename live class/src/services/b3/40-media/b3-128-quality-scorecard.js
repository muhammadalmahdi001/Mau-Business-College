// B3-128: one 0–100 media-quality score per class from measured round-trip time, packet loss, the share of poor-tier samples and connection failures, with the components shown.
export default {
  id: 'quality-scorecard',
  order: 190.4,
  group: 'media',
  codes: {
    'B3-128': ['B', 'Class media-quality scorecard: 0–100 from RTT, loss, poor-tier share and failures'],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Media quality score',
    summary:
      'Score = 100 − penalties. RTT: up to 30 points (0 at ≤100 ms, full at ≥600 ms median). Loss: up to 30 (0 at ≤1%, full at ≥10% mean). Poor-tier share: up to 25. Connection failures per participant: up to 15. It describes the network path as the browsers measured it.',
    actions: [
      {
        id: 'run',
        label: 'Score',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/quality-score',
        fields: [],
        auto: true,
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const S = ctx.kit.stats;
    const lin = (x, lo, hi, max) => Math.max(0, Math.min(1, (x - lo) / (hi - lo))) * max;
    ctx.route('GET', '/api/v1/sessions/:sid/b3/quality-score', { need: 'teaching' }, r => {
      const q = ctx.db.t('quality').where(x => x.sessionId === r.session.id);
      if (q.length < 5) return { score: null, samples: q.length, note: 'Needs at least 5 quality samples.' };
      const rtt = S.median(q.map(x => x.rttMs)),
        loss = S.mean(q.map(x => x.lossPct)),
        poor = q.filter(x => x.tier === 'poor').length / q.length;
      const people = new Set(q.map(x => x.userId)).size;
      const fails =
        ctx.db.t('media_events').count(e => e.sessionId === r.session.id && e.state === 'failed') /
        Math.max(1, people);
      const pen = {
        rtt: lin(rtt, 100, 600, 30),
        loss: lin(loss, 1, 10, 30),
        poorShare: poor * 25,
        failures: Math.min(15, fails * 5),
      };
      const score = Math.round(100 - Object.values(pen).reduce((a, b) => a + b, 0));
      return {
        score,
        grade: score >= 80 ? 'good' : score >= 60 ? 'fair' : 'poor',
        samples: q.length,
        participants: people,
        medianRttMs: Math.round(rtt),
        meanLossPct: S.round(loss, 2),
        poorSharePct: Math.round(poor * 100),
        failuresPerPerson: S.round(fails, 2),
        penalties: Object.entries(pen)
          .map(([k, v]) => `${k} −${S.round(v, 1)}`)
          .join(', '),
      };
    });
  },
};
