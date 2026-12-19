// B3-036: finds trainers whose consecutive classes leave less than N minutes between them (no time to reset, eat, or travel between rooms).
export default {
  id: 'back-to-back-warning',
  order: 125,
  group: 'scheduling',
  codes: {
    'B3-036': ['B', 'Back-to-back warning: trainer gaps below a minimum between consecutive classes'],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Back-to-back classes',
    summary:
      "Sorts each trainer's upcoming classes and reports gaps shorter than the minimum (overlaps are reported as negative gaps).",
    actions: [
      {
        id: 'run',
        label: 'Check gaps',
        method: 'GET',
        path: '/api/v1/b3/sched/back-to-back',
        fields: [
          { name: 'minGapMin', label: 'Minimum gap (min)', type: 'number', default: 15 },
          { name: 'days', label: 'Days ahead', type: 'number', default: 14 },
        ],
        auto: true,
        render: {
          type: 'table',
          rows: 'tight',
          cols: [
            { key: 'trainer', label: 'Trainer' },
            { key: 'first', label: 'Ends' },
            { key: 'second', label: 'Next class' },
            { key: 'gapMin', label: 'Gap (min)' },
            { key: 'at', label: 'When', fmt: 'time' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/b3/sched/back-to-back', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { minGapMin: 'int:0..240?', days: 'int:1..90?' });
      const min = b.minGapMin ?? 15,
        t0 = Date.now(),
        t1 = t0 + (b.days || 14) * 86400000;
      const by = new Map();
      for (const s of ctx.kit.sessionsWhere(
        s => !['cancelled', 'archived'].includes(s.status) && s.plannedEnd > t0 && s.plannedStart < t1,
      )) {
        const id = ctx.kit.leadIdOf(s);
        if (r.user.role !== 'admin' && id !== r.user.id) continue;
        (by.get(id) || by.set(id, []).get(id)).push(s);
      }
      const tight = [];
      for (const [id, list] of by) {
        list.sort((a, c) => a.plannedStart - c.plannedStart);
        for (let i = 1; i < list.length; i++) {
          const gap = Math.round((list[i].plannedStart - list[i - 1].plannedEnd) / 60000);
          if (gap < min)
            tight.push({
              trainer: ctx.kit.userName(id),
              first: ctx.kit.cls(list[i - 1]).title,
              second: ctx.kit.cls(list[i]).title,
              gapMin: gap,
              at: list[i].plannedStart,
            });
        }
      }
      return { tight };
    });
  },
};
