// B5-118: per day: classes held, class hours and participant-hours (sum of every attendee's attended time) for capacity planning and usage reporting.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'participant-hours-daily',
  code: 'B5-118',
  group: 'reports3',
  order: 524,
  who: ['admin'],
  name: 'Participant-hours per day: platform usage series',
  summary:
    'For the last N days (default 30): ended classes, hours from actual start to end, participant-hours from the attendance engine’s attended time, and peak attendance in any class that day. Shows real load by day, not just the timetable.',
  actions: [
    get(
      'Series',
      '/api/v1/b5/reports/participant-hours',
      tbl(
        'rows',
        'day|Day',
        'classes|Classes',
        'classHours|Class hours',
        'participantHours|Participant-hours',
        'peak|Largest class',
      ),
      { fields: [F.num('days', 'Last N days', 30)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/reports/participant-hours', { need: 'admin' }, r => {
      const days = Math.max(1, Math.min(365, Number(r.query.days) || 30));
      const since = Date.now() - days * 86400000;
      const by = new Map();
      for (const s of ctx.kit.endedSessions({ since })) {
        const d = ctx.kit.tz.dayKey(s.actualStart || s.plannedStart);
        const x = by.get(d) || { classes: 0, ch: 0, ph: 0, peak: 0 };
        x.classes++;
        x.ch += s.actualStart && s.actualEnd ? (s.actualEnd - s.actualStart) / 3600000 : 0;
        let ph = 0,
          n = 0;
        for (const a of ctx.kit.attendanceOf(s.id)) {
          ph += (a.computed?.attendedMs || 0) / 3600000;
          if (ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))) n++;
        }
        x.ph += ph;
        x.peak = Math.max(x.peak, n);
        by.set(d, x);
      }
      const rows = [...by]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([day, x]) => ({
          day,
          classes: x.classes,
          classHours: Math.round(x.ch * 10) / 10,
          participantHours: Math.round(x.ph * 10) / 10,
          peak: x.peak,
        }));
      return {
        days,
        rows,
        totalParticipantHours: Math.round(rows.reduce((a, x) => a + x.participantHours, 0) * 10) / 10,
      };
    });
  },
});
