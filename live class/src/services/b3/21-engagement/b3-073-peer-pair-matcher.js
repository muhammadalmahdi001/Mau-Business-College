// B3-073: pairs stronger and weaker students for peer help (rank i with rank n−1−i), avoiding pairs already made in recent classes of the same cohort.
export default {
  id: 'peer-pair-matcher',
  order: 143.2,
  group: 'engagement',
  codes: { 'B3-073': ['B', 'Peer-pair matcher: strong–weak pairing with repeat-avoidance'] },
  ui: {
    scope: 'session',
    who: ['staff'],
    title: 'Peer pairs',
    summary:
      'Ranks students by the same composite as the group former and pairs top with bottom; an odd student makes a trio. Pairs used in the last 3 classes are swapped where possible. Can apply as breakout rooms.',
    actions: [
      {
        id: 'run',
        label: 'Make pairs',
        method: 'POST',
        path: '/api/v1/sessions/:sid/pairs',
        fields: [{ name: 'apply', label: 'Apply as breakout rooms', type: 'checkbox' }],
        render: {
          type: 'table',
          rows: 'pairs',
          cols: [
            { key: 'name', label: 'Room' },
            { key: 'members', label: 'Members', fmt: 'json' },
            { key: 'repeat', label: 'Repeat pair', fmt: 'bool' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const H = () => ctx.db.t('b3_pairs');
    ctx.route('POST', '/api/v1/sessions/:sid/pairs', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { apply: 'bool?' });
      const g = ctx.groupsPropose(r, 2, 'balanced');
      const rank = [...g[0].userIds.map((u, i) => [u, i * 2]), ...g[1].userIds.map((u, i) => [u, i * 2 + 1])]
        .sort((a, c) => a[1] - c[1])
        .map(x => x[0]);
      const names = new Map(ctx.kit.membersOf(r.session.id).map(m => [m.userId, m.displayName]));
      const cohort = ctx.kit.cls(r.session).cohortId;
      const recent = new Set(
        H()
          .where(x => x.cohortId === cohort && Date.now() - x.createdAt < 21 * 86400000)
          .map(x => x.key),
      );
      const key = (a, c) => [a, c].sort().join('|');
      const n = rank.length;
      if (n < 2) throw new ctx.HttpError(409, 'need_two_students');
      let pairs = [];
      for (let i = 0; i < Math.floor(n / 2); i++) pairs.push([rank[i], rank[n - 1 - i]]);
      if (n % 2) pairs[pairs.length - 1].push(rank[Math.floor(n / 2)]);
      for (let i = 0; i < pairs.length - 1; i++)
        if (recent.has(key(pairs[i][0], pairs[i][1]))) {
          const j = i + 1;
          [pairs[i][1], pairs[j][1]] = [pairs[j][1], pairs[i][1]];
        }
      const out = pairs.map((p, i) => ({
        name: 'Pair ' + (i + 1),
        userIds: p,
        members: p.map(u => names.get(u)),
        repeat: recent.has(key(p[0], p[1])),
      }));
      for (const p of pairs) H().insert({ cohortId: cohort, sessionId: r.session.id, key: key(p[0], p[1]) });
      if (b.apply)
        ctx.routeTable
          .find(x => x.method === 'POST' && x.p === '/api/v1/sessions/:sid/breakouts')
          .handler({ ...r, body: { rooms: out.map(o => ({ name: o.name, userIds: o.userIds })) } });
      return { pairs: out.map(({ userIds, ...o }) => o), applied: !!b.apply };
    });
  },
};
