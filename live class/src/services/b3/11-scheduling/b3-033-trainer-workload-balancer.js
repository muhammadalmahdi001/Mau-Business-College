// B3-033: weekly teaching hours per trainer vs a target, spread statistics, and concrete suggestions to move a class from an overloaded to an eligible, free, lightly loaded trainer.
export default {
  id: 'trainer-workload-balancer',
  order: 122,
  group: 'scheduling',
  codes: {
    'B3-033': [
      'B',
      'Trainer workload balancer: weekly hours vs target, imbalance flags, concrete move suggestions',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Trainer workload balancer',
    summary:
      'Counts planned hours of non-cancelled classes where the trainer leads (substitutes included) for the ISO week. Overload = above target hours; suggestions only propose moves to eligible, free trainers.',
    actions: [
      {
        id: 'run',
        label: 'Analyse a week',
        method: 'GET',
        path: '/api/v1/b3/sched/workload',
        fields: [
          { name: 'date', label: 'Any day in the week', type: 'date', optional: true },
          { name: 'targetHours', label: 'Target hours/week', type: 'number', default: 18 },
        ],
        render: {
          type: 'table',
          rows: 'trainers',
          cols: [
            { key: 'name', label: 'Trainer' },
            { key: 'classes', label: 'Classes' },
            { key: 'hours', label: 'Hours' },
            { key: 'flag', label: 'Flag' },
          ],
        },
        note: 'summaryText',
      },
      {
        id: 'sug',
        label: 'Move suggestions',
        method: 'GET',
        path: '/api/v1/b3/sched/workload',
        fields: [
          { name: 'date', label: 'Any day in the week', type: 'date', optional: true },
          { name: 'targetHours', label: 'Target hours/week', type: 'number', default: 18 },
        ],
        render: {
          type: 'table',
          rows: 'suggestions',
          cols: [
            { key: 'title', label: 'Class' },
            { key: 'plannedStart', label: 'When', fmt: 'time' },
            { key: 'from', label: 'From' },
            { key: 'to', label: 'To' },
            { key: 'toHours', label: 'Their hours then' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const { stats, tz } = ctx.kit;
    ctx.route('GET', '/api/v1/b3/sched/workload', { need: 'admin' }, r => {
      const b = ctx.validate(r.query, { date: 'str:10..10?', targetHours: 'num:1..80?' });
      const target = b.targetHours ?? 18;
      const ref = b.date ? Date.parse(b.date + 'T12:00:00+03:00') : Date.now();
      const wk = tz.weekKey(ref);
      const ss = ctx.kit.sessionsWhere(s => s.status !== 'cancelled' && tz.weekKey(s.plannedStart) === wk);
      const by = new Map();
      for (const u of ctx.db.t('users').where(u => u.role === 'trainer' && u.active))
        by.set(u.id, { userId: u.id, name: u.name, classes: 0, hours: 0, list: [] });
      for (const s of ss) {
        const t = by.get(ctx.kit.leadIdOf(s));
        if (t) {
          t.classes++;
          t.hours += (s.plannedEnd - s.plannedStart) / 3600000;
          t.list.push(s);
        }
      }
      const rows = [...by.values()].map(t => ({ ...t, hours: stats.round(t.hours, 1) }));
      const mean = stats.mean(rows.map(x => x.hours)),
        sd = stats.stdev(rows.map(x => x.hours));
      for (const t of rows)
        t.flag = t.hours > target ? 'overloaded' : rows.length > 1 && t.hours < 0.5 * mean ? 'light' : 'ok';
      const light = rows.filter(t => t.flag !== 'overloaded').sort((a, b) => a.hours - b.hours);
      const sug = [];
      for (const t of rows.filter(x => x.flag === 'overloaded')) {
        let h = t.hours;
        for (const s of t.list.sort(
          (a, c) => c.plannedEnd - c.plannedStart - (a.plannedEnd - a.plannedStart),
        )) {
          if (h <= target) break;
          const cls = ctx.kit.cls(s);
          const cand = light.find(
            c =>
              c.hours + (s.plannedEnd - s.plannedStart) / 3600000 <= target &&
              ctx.portal.trainerAssigned(ctx.kit.user(c.userId).externalId, cls.cohortId) &&
              !ctx.conflicts
                .find({
                  leadId: c.userId,
                  coIds: [],
                  start: s.plannedStart,
                  end: s.plannedEnd,
                  exclude: s.id,
                })
                .some(x => x.kind === 'trainer'),
          );
          if (cand) {
            sug.push({
              sessionId: s.id,
              title: cls.title,
              plannedStart: s.plannedStart,
              from: t.name,
              to: cand.name,
              toHours: stats.round(cand.hours + (s.plannedEnd - s.plannedStart) / 3600000, 1),
            });
            cand.hours += (s.plannedEnd - s.plannedStart) / 3600000;
            h -= (s.plannedEnd - s.plannedStart) / 3600000;
          }
        }
      }
      return {
        week: wk,
        targetHours: target,
        meanHours: stats.round(mean, 1),
        stdevHours: stats.round(sd, 1),
        trainers: rows.map(({ list, ...x }) => x).sort((a, b) => b.hours - a.hours),
        suggestions: sug,
        summaryText: `Week ${wk}: mean ${stats.round(mean, 1)} h, spread (sd) ${stats.round(sd, 1)} h across ${rows.length} trainers.`,
      };
    });
  },
};
