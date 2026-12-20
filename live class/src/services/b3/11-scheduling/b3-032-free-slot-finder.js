// B3-032: finds start times where trainer, cohort and room are all free (with a buffer), inside working hours, skipping weekends and holidays. Engine shared as ctx.b3.slots.
export default {
  id: 'free-slot-finder',
  order: 121,
  group: 'scheduling',
  codes: {
    'B3-032': [
      'B',
      'Free-slot finder: conflict-free class slots within working hours, buffers, weekends and holidays excluded',
    ],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Free-slot finder',
    summary:
      'Scans days ahead in 30-minute steps using the same clash checks as class creation (trainer, shared students, room) plus a buffer before and after.',
    actions: [
      {
        id: 'find',
        label: 'Find slots',
        method: 'GET',
        path: '/api/v1/b3/sched/free-slots',
        fields: [
          { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
          { name: 'leadId', label: 'Trainer', ref: 'trainers', optional: true },
          { name: 'roomId', label: 'Room id', type: 'text', optional: true },
          { name: 'durationMin', label: 'Duration (min)', type: 'number', default: 90 },
          { name: 'days', label: 'Days ahead', type: 'number', default: 7 },
          { name: 'dayStart', label: 'Day starts', type: 'text', default: '08:00' },
          { name: 'dayEnd', label: 'Day ends', type: 'text', default: '17:00' },
          { name: 'gapMin', label: 'Buffer (min)', type: 'number', default: 10 },
        ],
        render: {
          type: 'table',
          rows: 'slots',
          cols: [
            { key: 'start', label: 'Start', fmt: 'time' },
            { key: 'end', label: 'End', fmt: 'time' },
            { key: 'weekday', label: 'Day' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const { tz } = ctx.kit;
    const hm = s => {
      const m = /^(\d{1,2}):(\d{2})$/.exec(s);
      if (!m || +m[1] > 23 || +m[2] > 59) throw new ctx.HttpError(400, 'invalid_time_of_day');
      return +m[1] * 60 + +m[2];
    };
    const find = o => {
      const cron = ctx.b3.cron,
        from = o.from ?? Date.now(),
        base = tz.parts(from),
        out = [],
        a = hm(o.dayStart || '08:00'),
        z = hm(o.dayEnd || '17:00'),
        step = o.stepMin || 30,
        gap = (o.gapMin ?? 10) * 60000,
        dur = o.durationMin * 60000;
      for (let i = 0; i < o.days && out.length < (o.limit || 12); i++) {
        const D = new Date(Date.UTC(base.y, base.m - 1, base.d + i)),
          y = D.getUTCFullYear(),
          m = D.getUTCMonth() + 1,
          d = D.getUTCDate(),
          wd = D.getUTCDay();
        if (o.skipWeekends !== false && (wd === 0 || wd === 6)) continue;
        if (o.skipHolidays !== false && ctx.b3.holidays?.isHoliday(cron.localToUtc(y, m, d, 12, 0))) continue;
        for (let t = a; t + o.durationMin <= z && out.length < (o.limit || 12); t += step) {
          const start = cron.localToUtc(y, m, d, Math.floor(t / 60), t % 60),
            end = start + dur;
          if (start < from) continue;
          const bad = ctx.conflicts
            .find({
              leadId: o.leadId,
              coIds: o.coIds || [],
              cohortId: o.cohortId,
              roomId: o.roomId,
              start: start - gap,
              end: end + gap,
            })
            .filter(c => c.kind !== 'holiday');
          if (!bad.length && (!o.extraCheck || !o.extraCheck(start, end)))
            out.push({ start, end, weekday: tz.WD[wd] });
        }
      }
      return out;
    };
    ctx.b3.slots = { find };
    ctx.route('GET', '/api/v1/b3/sched/free-slots', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, {
        cohortId: 'str:1..40',
        leadId: 'str:1..64?',
        roomId: 'str:1..40?',
        durationMin: 'int:15..480',
        days: 'int:1..60',
        dayStart: 'str:4..5?',
        dayEnd: 'str:4..5?',
        gapMin: 'int:0..120?',
      });
      const leadId = r.user.role === 'admin' ? b.leadId : r.user.id;
      return { slots: find({ ...b, leadId }) };
    });
  },
};
