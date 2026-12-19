// B8-049: projects the real finish time from how long the finished agenda items took against their plan.
import { watched, clamp, round } from '../../../lib/b8.js';
export const forecast = (s, ag, tm, now) => {
  const done = ag.items.filter(i => i.done),
    rest = ag.items.filter(i => !i.done);
  const planned = done.reduce((x, i) => x + i.minutes, 0);
  const elapsed = (now - s.actualStart) / 60000;
  if (planned < 5) return null;
  const cur = ag.items.find(i => i.id === ag.currentId && !i.done);
  const curLeft = cur && tm?.endsAt ? Math.max(0, (tm.endsAt - now) / 60000) : cur ? cur.minutes : 0;
  const remaining = rest.filter(i => !cur || i.id !== cur.id).reduce((x, i) => x + i.minutes, 0) + curLeft;
  const ratio = elapsed / planned;
  const projEnd = s.actualStart + (elapsed + remaining * ratio) * 60000;
  return { ratio, projEnd, overrunMin: (projEnd - s.plannedEnd) / 60000 };
};
export default watched({
  id: 'agenda-drift-forecast',
  code: 'B8-049',
  group: 'live8',
  order: 1307,
  alert: 'live.agenda_overrun',
  path: '/api/v1/b8/live/agenda-drift',
  name: 'Agenda drift forecast: projected finish time against the planned end',
  summary:
    'Pace = minutes since the class began ÷ planned minutes of the agenda items already done. Projected end = now + remaining planned minutes × pace (the running item counts only its timer’s remaining time). Classes projected to overrun by more than the limit (default 10 minutes) are listed and the lead is alerted. Needs at least 5 planned minutes done.',
  fields: [{ name: 'limitMin', label: 'Overrun limit (min)', type: 'number', default: 10, optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'pace', label: 'Pace (× plan)' },
    { key: 'projectedEnd', label: 'Projected end', fmt: 'time' },
    { key: 'overrunMin', label: 'Overrun (min)' },
  ],
  run(ctx, r) {
    const lim = clamp(r.query.limitMin, 10, 1, 120),
      now = Date.now();
    const rows = [];
    for (const s of ctx.db.t('sessions').where(s => s.status === 'live' && s.actualStart)) {
      if (!ctx.kit.mineOrAdmin(r, s)) continue;
      const f = forecast(
        s,
        ctx.sstate(s.id, 'agenda', { items: [], currentId: null }),
        ctx.sstate(s.id, 'timer', { endsAt: null }),
        now,
      );
      if (!f || f.overrunMin <= lim) continue;
      rows.push({
        title: ctx.kit.cls(s).title,
        pace: round(f.ratio, 2),
        projectedEnd: Math.round(f.projEnd),
        overrunMin: round(f.overrunMin, 1),
      });
      if (r.system)
        ctx.kit.alert({
          kind: 'live.agenda_overrun',
          sessionId: s.id,
          key: 'b8agenda:' + s.id,
          severity: 'info',
          ttlMs: 20 * 60000,
          text: `At this pace the class will finish about ${Math.round(f.overrunMin)} minutes late.`,
        });
    }
    return { rows, summary: `${rows.length} class(es) projected to overrun.` };
  },
});
