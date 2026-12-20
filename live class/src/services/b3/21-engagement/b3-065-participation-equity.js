// B3-065: how evenly is participation spread? Gini coefficient and top-contributor share of all student interactions in a class, plus how many present students took part at all.
export default {
  id: 'participation-equity',
  order: 141.1,
  group: 'engagement',
  codes: {
    'B3-065': ['B', 'Participation equity: Gini and top-3 share of interactions, silent-student count'],
  },
  ui: {
    scope: 'session',
    who: ['staff'],
    title: 'Participation equity',
    summary:
      'Interactions = answers + chat + questions + reactions + hands. Gini 0 = perfectly even, 1 = one person did everything. Flags classes dominated by a few voices.',
    actions: [
      {
        id: 'run',
        label: 'Equity of this class',
        method: 'GET',
        path: '/api/v1/sessions/:sid/participation-equity',
        fields: [],
        auto: true,
        render: {
          type: 'kv',
          keys: ['presentStudents', 'participated', 'silent', 'gini', 'top3SharePct', 'verdict'],
          fmt: { top3SharePct: 'pct' },
        },
      },
    ],
  },
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/sessions/:sid/participation-equity', { need: 'staff' }, r => {
      const present = ctx.kit
        .attendanceOf(r.session.id)
        .filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a)))
        .map(a => a.userId)
        .filter(u => ctx.kit.user(u)?.role === 'student');
      const sc = ctx.b3.engagement?.sessionScores(r.session) || [];
      const by = new Map(sc.map(x => [x.userId, x.answers + x.chat + x.questions + x.reactions + x.hands]));
      const v = present.map(u => by.get(u) || 0);
      const total = stats.sum(v);
      const top3 = [...v].sort((a, b) => b - a).slice(0, 3);
      const g = stats.round(stats.gini(v), 2);
      const share = stats.pct(stats.sum(top3), total);
      const silent = v.filter(x => x === 0).length;
      return {
        presentStudents: v.length,
        participated: v.length - silent,
        silent,
        gini: g,
        top3SharePct: share,
        verdict: !v.length
          ? 'no attendance records yet'
          : !total
            ? 'nobody interacted'
            : g > 0.6 || share > 60
              ? 'dominated by a few voices: try cold-calling or small groups'
              : g > 0.4
                ? 'moderately uneven'
                : 'well spread',
      };
    });
  },
};
