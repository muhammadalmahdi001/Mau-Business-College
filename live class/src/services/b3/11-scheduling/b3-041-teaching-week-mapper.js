// B3-041: maps each session to a teaching week of the term (from a configured term start) and compares planned hours per week with delivered hours.
export default {
  id: 'teaching-week-mapper',
  order: 128.8,
  group: 'scheduling',
  codes: {
    'B3-041': [
      'B',
      'Teaching-week mapper: term week numbers, planned vs delivered hours per week for a class/cohort',
    ],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Teaching weeks',
    summary:
      'Week 1 starts on the Monday of the configured term start date. Planned hours = non-cancelled sessions; delivered hours = measured live time of ended sessions.',
    actions: [
      {
        id: 'run',
        label: 'Hours per teaching week',
        method: 'GET',
        path: '/api/v1/b3/sched/teaching-weeks',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: {
          type: 'table',
          rows: 'weeks',
          cols: [
            { key: 'week', label: 'Teaching week' },
            { key: 'planned', label: 'Planned h' },
            { key: 'delivered', label: 'Delivered h' },
            { key: 'classes', label: 'Classes' },
            { key: 'flag', label: 'Flag' },
          ],
        },
        note: 'text',
      },
      {
        id: 'set',
        label: 'Set term',
        who: ['admin'],
        method: 'PUT',
        path: '/api/v1/b3/sched/term',
        fields: [
          { name: 'termStart', label: 'Term start date', type: 'date' },
          { name: 'weeks', label: 'Teaching weeks', type: 'number', default: 13 },
          {
            name: 'targetHoursPerWeek',
            label: 'Target hours/week (optional)',
            type: 'number',
            optional: true,
          },
        ],
        render: { type: 'kv', path: 'term' },
      },
    ],
  },
  init(ctx) {
    const { stats } = ctx.kit;
    const cfg = ctx.kit.cfg('teaching-weeks', { termStart: null, weeks: 13, targetHoursPerWeek: 0 });
    const mondayOf = ms => {
      const d = new Date(ms + 3 * 3600000);
      const wd = d.getUTCDay() || 7;
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - (wd - 1)) - 3 * 3600000;
    };
    ctx.b3.teachingWeek = ts => {
      const t = cfg.get();
      if (!t.termStart) return null;
      const w =
        Math.floor((mondayOf(ts) - mondayOf(Date.parse(t.termStart + 'T00:00:00+03:00'))) / (7 * 86400000)) +
        1;
      return w >= 1 && w <= t.weeks ? w : null;
    };
    ctx.route('PUT', '/api/v1/b3/sched/term', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        termStart: 'str:10..10',
        weeks: 'int:1..52?',
        targetHoursPerWeek: 'num:0..80?',
      });
      if (Number.isNaN(Date.parse(b.termStart))) throw new ctx.HttpError(400, 'invalid_date');
      const v = cfg.set(b);
      ctx.log.audit(r, 'term.configured', v);
      return { term: v };
    });
    ctx.route('GET', '/api/v1/b3/sched/teaching-weeks', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      const t = cfg.get();
      if (!t.termStart)
        return { weeks: [], text: 'No term configured yet (admin: set the term start date).' };
      const rows = Array.from({ length: t.weeks }, (_, i) => ({
        week: i + 1,
        planned: 0,
        delivered: 0,
        classes: 0,
      }));
      for (const s of ctx.kit.sessionsWhere(
        (s, c) => c.cohortId === b.cohortId && s.status !== 'cancelled',
      )) {
        const w = ctx.b3.teachingWeek(s.plannedStart);
        if (!w) continue;
        const row = rows[w - 1];
        row.classes++;
        row.planned += (s.plannedEnd - s.plannedStart) / 3600000;
        if (s.status === 'ended' && s.actualStart && s.actualEnd)
          row.delivered += (s.actualEnd - s.actualStart) / 3600000;
      }
      for (const x of rows) {
        x.planned = stats.round(x.planned, 1);
        x.delivered = stats.round(x.delivered, 1);
        x.flag = !x.classes
          ? 'no classes'
          : t.targetHoursPerWeek && x.planned < t.targetHoursPerWeek
            ? 'below target'
            : '';
      }
      return {
        weeks: rows,
        text: `Term starts ${t.termStart}, ${t.weeks} weeks${t.targetHoursPerWeek ? ', target ' + t.targetHoursPerWeek + ' h/week' : ''}.`,
      };
    });
  },
};
