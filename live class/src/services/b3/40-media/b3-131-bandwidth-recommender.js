// B3-131: recommends a media tier for each student from their own recent samples (median throughput, RTT and loss), and lists who should be asked to go audio-only so the class stays smooth.
export default {
  id: 'bandwidth-recommender',
  order: 190.7,
  group: 'media',
  codes: {
    'B3-131': ['B', 'Bandwidth recommender: per-student tier advice from their own recent quality samples'],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin', 'student'],
    title: 'Bandwidth advice',
    summary:
      "Uses each person's last 10 minutes of samples. Audio-only if median throughput < 150 kbps, loss > 8% or RTT > 600 ms; fair video if throughput < 400 kbps, loss > 3% or RTT > 250 ms; else good. Students see only their own advice.",
    actions: [
      {
        id: 'run',
        label: 'Advice',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/bandwidth-advice',
        fields: [],
        auto: true,
        who: ['trainer', 'admin', 'student'],
        render: {
          type: 'table',
          rows: 'advice',
          cols: [
            { key: 'name', label: 'Student' },
            { key: 'samples', label: 'Samples' },
            { key: 'kbps', label: 'Median kbps' },
            { key: 'rttMs', label: 'RTT ms' },
            { key: 'lossPct', label: 'Loss %' },
            { key: 'recommend', label: 'Recommend' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const S = ctx.kit.stats;
    ctx.route('GET', '/api/v1/sessions/:sid/b3/bandwidth-advice', { need: 'access' }, r => {
      const staff = ctx.kit.isStaffRel(r.access.relation) || r.access.relation === 'assessor';
      const by = new Map();
      for (const x of ctx.db
        .t('quality')
        .where(
          x =>
            x.sessionId === r.session.id && x.ts > Date.now() - 600000 && (staff || x.userId === r.user.id),
        ))
        (by.get(x.userId) || by.set(x.userId, []).get(x.userId)).push(x);
      const advice = [...by.entries()]
        .filter(([, l]) => l.length >= 3)
        .map(([uid, l]) => {
          const kbps = S.median(l.map(x => x.kbps)),
            rtt = S.median(l.map(x => x.rttMs)),
            loss = S.mean(l.map(x => x.lossPct));
          const rec =
            kbps < 150 || loss > 8 || rtt > 600
              ? 'audio-only'
              : kbps < 400 || loss > 3 || rtt > 250
                ? 'fair video'
                : 'good video';
          return {
            userId: uid,
            name: ctx.kit.userName(uid),
            samples: l.length,
            kbps: Math.round(kbps),
            rttMs: Math.round(rtt),
            lossPct: S.round(loss, 1),
            recommend: rec,
          };
        });
      return {
        advice: advice.sort((a, c) => a.kbps - c.kbps),
        askAudioOnly: staff ? advice.filter(x => x.recommend === 'audio-only').map(x => x.name) : undefined,
      };
    });
  },
};
