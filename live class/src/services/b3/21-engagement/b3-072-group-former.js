// B3-072: forms balanced mixed-ability groups (snake draft by a composite of quiz average and attendance) or random groups, and can apply them as breakout rooms through the existing breakout service.
import crypto from 'node:crypto';
export default {
  id: 'group-former',
  order: 143.1,
  group: 'engagement',
  codes: {
    'B3-072': ['B', 'Group former: balanced snake-draft or random groups, applicable as breakout rooms'],
  },
  ui: {
    scope: 'session',
    who: ['staff'],
    title: 'Group former',
    summary:
      'Balanced: students ranked by 0.6 × quiz average + 0.4 × attendance rate, dealt to groups in a snake order so every group has a similar mean. Random: seeded shuffle. Applying creates breakout rooms (existing rules apply).',
    actions: [
      {
        id: 'prop',
        label: 'Propose groups',
        method: 'POST',
        path: '/api/v1/sessions/:sid/groups/propose',
        fields: [
          { name: 'groups', label: 'Number of groups', type: 'number', default: 4 },
          {
            name: 'mode',
            label: 'Mode',
            type: 'select',
            options: ['balanced', 'random'],
            default: 'balanced',
          },
          { name: 'apply', label: 'Apply as breakout rooms now', type: 'checkbox' },
        ],
        render: {
          type: 'table',
          rows: 'groups',
          cols: [
            { key: 'name', label: 'Group' },
            { key: 'size', label: 'Size' },
            { key: 'meanScore', label: 'Mean composite' },
            { key: 'members', label: 'Members', fmt: 'json' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const { stats } = ctx.kit;
    const composite = (s, uid) => {
      const cls = ctx.kit.cls(s);
      const M = ctx.kit.matrix({ cohortId: cls.cohortId });
      const sids = new Set(M.sessions.map(x => x.id));
      const q = ctx.db
        .t('quiz_attempts')
        .where(a => a.userId === uid && sids.has(a.sessionId) && a.submittedAt && a.max)
        .map(a => a.score / a.max);
      const att = M.rate(uid).pct;
      return (
        (Math.round(100 * (0.6 * (q.length ? stats.mean(q) : 0.5) + 0.4 * ((att ?? 50) / 100))) / 100) * 100
      );
    };
    ctx.groupsPropose = (r, n, mode) => {
      const stu = ctx.kit.membersOf(r.session.id, m => m.role === 'student' && m.state === 'active');
      if (stu.length < n)
        throw new ctx.HttpError(409, 'fewer_students_than_groups', { students: stu.length });
      const rows = stu.map(m => ({
        userId: m.userId,
        name: m.displayName,
        score: composite(r.session, m.userId),
      }));
      const groups = Array.from({ length: n }, (_, i) => ({ name: 'Group ' + (i + 1), list: [] }));
      if (mode === 'random') {
        const rnd = crypto.randomBytes(rows.length);
        rows
          .map((x, i) => ({ x, k: rnd[i] }))
          .sort((a, b) => a.k - b.k)
          .forEach(({ x }, i) => groups[i % n].list.push(x));
      } else
        rows
          .sort((a, b) => b.score - a.score)
          .forEach((x, i) => {
            const round = Math.floor(i / n),
              pos = i % n;
            groups[round % 2 === 0 ? pos : n - 1 - pos].list.push(x);
          });
      return groups.map(g => ({
        name: g.name,
        size: g.list.length,
        meanScore: stats.round(stats.mean(g.list.map(x => x.score)), 1),
        members: g.list.map(x => x.name),
        userIds: g.list.map(x => x.userId),
      }));
    };
    ctx.route('POST', '/api/v1/sessions/:sid/groups/propose', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { groups: 'int:2..10', mode: 'enum:balanced|random?', apply: 'bool?' });
      const groups = ctx.groupsPropose(r, b.groups, b.mode || 'balanced');
      let applied = false;
      if (b.apply) {
        const rt = ctx.routeTable.find(x => x.method === 'POST' && x.p === '/api/v1/sessions/:sid/breakouts');
        rt.handler({ ...r, body: { rooms: groups.map(g => ({ name: g.name, userIds: g.userIds })) } });
        applied = true;
      }
      return { groups: groups.map(({ userIds, ...g }) => g), applied };
    });
  },
};
