// B3-061: how close do trainers keep to the timetable? Start delay, finish difference and on-time rate per trainer from ended classes.
export default {
  id: 'trainer-punctuality',
  order: 133.3,
  group: 'attendance',
  codes: {
    'B3-061': [
      'B',
      'Trainer punctuality: start delay, finish variance, on-time rate and never-started classes',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Trainer punctuality',
    summary:
      'Start delay = actual start − planned start (negative = early). On time = within the tolerance. Includes classes that were scheduled but never went live.',
    actions: [
      {
        id: 'run',
        label: 'By trainer',
        method: 'GET',
        path: '/api/v1/b3/attendance/trainer-punctuality',
        fields: [
          { name: 'days', label: 'Last N days', type: 'number', default: 60 },
          { name: 'toleranceMin', label: 'On-time tolerance (min)', type: 'number', default: 5 },
        ],
        render: {
          type: 'table',
          rows: 'trainers',
          cols: [
            { key: 'name', label: 'Trainer' },
            { key: 'classes', label: 'Classes' },
            { key: 'meanDelay', label: 'Mean start delay (min)' },
            { key: 'onTimePct', label: 'On time', fmt: 'pct' },
            { key: 'meanOverrun', label: 'Mean finish diff (min)' },
            { key: 'neverStarted', label: 'Never started' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b3/attendance/trainer-punctuality', { need: 'admin' }, r => {
      const b = ctx.validate(r.query, { days: 'int:1..730?', toleranceMin: 'int:0..60?' });
      const since = Date.now() - (b.days || 60) * 86400000,
        tol = b.toleranceMin ?? 5;
      const by = new Map();
      for (const s of ctx.kit.sessionsWhere(s => s.plannedStart >= since && s.plannedStart < Date.now())) {
        const id = ctx.kit.leadIdOf(s);
        const e = by.get(id) || by.set(id, { d: [], o: [], n: 0, never: 0 }).get(id);
        if (s.actualStart) {
          e.n++;
          e.d.push((s.actualStart - s.plannedStart) / 60000);
          if (s.actualEnd) e.o.push((s.actualEnd - s.plannedEnd) / 60000);
        } else if (['cancelled', 'scheduled', 'open'].includes(s.status) && s.status !== 'cancelled')
          e.never++;
      }
      return {
        trainers: [...by]
          .map(([id, e]) => ({
            name: ctx.kit.userName(id),
            classes: e.n,
            meanDelay: stats.round(stats.mean(e.d), 1),
            onTimePct: stats.pct(e.d.filter(x => Math.abs(x) <= tol).length, e.d.length),
            meanOverrun: stats.round(stats.mean(e.o), 1),
            neverStarted: e.never,
          }))
          .sort((a, c) => (c.meanDelay ?? 0) - (a.meanDelay ?? 0)),
      };
    });
  },
};
