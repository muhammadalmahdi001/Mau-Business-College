// B3-039: booked hours vs available hours per room per ISO week (rooms are the optional roomId on a class).
export default {
  id: 'room-utilisation',
  order: 128,
  group: 'scheduling',
  codes: { 'B3-039': ['B', 'Room utilisation: booked vs available hours per room per week'] },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Room utilisation',
    summary:
      'Counts planned hours of non-cancelled classes per room against configurable opening hours per day and days per week. Online-only classes (no room) are reported separately.',
    actions: [
      {
        id: 'run',
        label: 'Utilisation by week',
        method: 'GET',
        path: '/api/v1/b3/sched/rooms',
        fields: [
          { name: 'weeks', label: 'Weeks back/forward', type: 'number', default: 4 },
          { name: 'hoursPerDay', label: 'Open hours/day', type: 'number', default: 9 },
          { name: 'daysPerWeek', label: 'Days/week', type: 'number', default: 5 },
        ],
        render: {
          type: 'table',
          rows: 'rows',
          cols: [
            { key: 'room', label: 'Room' },
            { key: 'week', label: 'Week' },
            { key: 'booked', label: 'Booked h' },
            { key: 'available', label: 'Available h' },
            { key: 'pct', label: 'Utilisation', fmt: 'pct' },
          ],
        },
        note: 'text',
      },
    ],
  },
  init(ctx) {
    const { tz, stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b3/sched/rooms', { need: 'admin' }, r => {
      const b = ctx.validate(r.query, {
        weeks: 'int:1..26?',
        hoursPerDay: 'num:1..24?',
        daysPerWeek: 'int:1..7?',
      });
      const avail = (b.hoursPerDay ?? 9) * (b.daysPerWeek ?? 5),
        span = (b.weeks ?? 4) * 7 * 86400000;
      const t0 = Date.now() - span,
        t1 = Date.now() + span;
      const m = new Map();
      let online = 0;
      for (const s of ctx.kit.sessionsWhere(
        s => s.status !== 'cancelled' && s.plannedStart >= t0 && s.plannedStart <= t1,
      )) {
        const room = ctx.kit.cls(s).roomId;
        if (!room) {
          online++;
          continue;
        }
        const k = room + '|' + tz.weekKey(s.plannedStart);
        m.set(k, (m.get(k) || 0) + (s.plannedEnd - s.plannedStart) / 3600000);
      }
      const rows = [...m]
        .map(([k, h]) => {
          const [room, week] = k.split('|');
          return {
            room,
            week,
            booked: stats.round(h, 1),
            available: avail,
            pct: stats.round((100 * h) / avail, 0),
          };
        })
        .sort((a, c) => a.room.localeCompare(c.room) || a.week.localeCompare(c.week));
      return { rows, text: `${online} class(es) in the window have no room (online only).` };
    });
  },
};
