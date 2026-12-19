// B8-053: live turnout against the roster: an alert when too few have arrived after the grace time, and one when nearly everyone is in.
import { watched, clamp, round } from '../../../lib/b8.js';
export default watched({
  id: 'turnout-milestones',
  code: 'B8-053',
  group: 'live8',
  order: 1311,
  path: '/api/v1/b8/live/turnout',
  name: 'Turnout milestones: low-turnout and full-house alerts during a live class',
  summary:
    'Turnout = students admitted at least once ÷ enrolled roster. After the grace time (default 10 minutes) below the low mark (default 50%) the lead gets one alert; reaching the high mark (default 90%) sends one positive notice. The row shows the per-5-minute arrival curve.',
  fields: [
    { name: 'graceMin', label: 'Grace (min)', type: 'number', default: 10, optional: true },
    { name: 'lowPct', label: 'Low mark %', type: 'number', default: 50, optional: true },
    { name: 'highPct', label: 'High mark %', type: 'number', default: 90, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'admitted', label: 'Admitted' },
    { key: 'roster', label: 'Roster' },
    { key: 'turnoutPct', label: 'Turnout %' },
    { key: 'state', label: 'State' },
    { key: 'curve', label: 'Arrivals per 5 min' },
  ],
  run(ctx, r) {
    const grace = clamp(r.query.graceMin, 10, 1, 60) * 60000,
      lo = clamp(r.query.lowPct, 50, 1, 99),
      hi = clamp(r.query.highPct, 90, 2, 100),
      now = Date.now();
    const rows = [];
    for (const s of ctx.db.t('sessions').where(s => s.status === 'live' && s.actualStart)) {
      if (!ctx.kit.mineOrAdmin(r, s)) continue;
      const roster = ctx.kit.rosterOf(s).filter(u => ctx.kit.user(u)?.role === 'student');
      if (!roster.length) continue;
      const adm = ctx.kit.membersOf(s.id, m => m.role === 'student' && m.admittedAt);
      const pct = round((100 * adm.length) / roster.length, 1);
      const buckets = {};
      for (const m of adm) {
        const b = Math.max(0, Math.floor((m.admittedAt - s.actualStart) / 300000));
        buckets[b] = (buckets[b] || 0) + 1;
      }
      const curve = Object.keys(buckets)
        .sort((a, b) => a - b)
        .map(k => `${k * 5}m:${buckets[k]}`)
        .join(' ');
      let state = 'arriving';
      if (pct >= hi) state = 'full house';
      else if (now - s.actualStart >= grace && pct < lo) state = 'low turnout';
      if (r.system && state === 'low turnout')
        ctx.kit.alert({
          kind: 'live.low_turnout',
          sessionId: s.id,
          key: 'b8low:' + s.id,
          severity: 'warn',
          ttlMs: 3600000,
          text: `Only ${pct}% of the roster has arrived ${Math.round((now - s.actualStart) / 60000)} minutes in.`,
        });
      if (r.system && state === 'full house')
        ctx.notify([ctx.kit.leadIdOf(s)], {
          type: 'live.full_house',
          sessionId: s.id,
          title: 'Nearly everyone is here',
          body: `${pct}% of the roster has joined.`,
          dedupeKey: 'b8full:' + s.id,
        });
      rows.push({
        title: ctx.kit.cls(s).title,
        admitted: adm.length,
        roster: roster.length,
        turnoutPct: pct,
        state,
        curve,
      });
    }
    return {
      rows,
      summary: `${rows.filter(x => x.state === 'low turnout').length} class(es) with low turnout.`,
    };
  },
});
