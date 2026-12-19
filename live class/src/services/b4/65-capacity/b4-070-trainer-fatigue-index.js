// B4-070: 0–100 fatigue index per trainer from recent hours, consecutive teaching days, evening hours and back-to-back classes.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'trainer-fatigue-index',
  code: 'B4-070',
  group: 'capacity',
  order: 302,
  who: ['trainer', 'admin'],
  name: 'Trainer fatigue index: hours, streak, evenings, back-to-back',
  summary:
    'Over the 7 days up to now: index = 4 × teaching hours + 6 × longest run of consecutive teaching days + 5 × hours after 17:00 + 10 × back-to-back pairs (gap under 15 minutes). Under 40 fine, 40–70 high, over 70 critical. Trainers see only themselves; admins see everyone. A planning aid, not a judgement.',
  actions: [
    get(
      'Fatigue index',
      '/api/v1/b4/capacity/fatigue',
      tbl(
        'trainers',
        'name|Trainer',
        'hours|Hours (7 d)',
        'streak|Day streak',
        'eveningHours|After 17:00 (h)',
        'backToBack|Back-to-back',
        'index|Index',
        'level|Level',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const { tz, DAY } = ctx.kit;
    const leads = new Map();
    ctx.route('GET', '/api/v1/b4/capacity/fatigue', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const from = Date.now() - 7 * DAY;
      leads.clear();
      for (const s of ctx.kit.sessionsWhere(
        s =>
          s.status !== 'cancelled' &&
          s.status !== 'draft' &&
          s.plannedEnd > from &&
          s.plannedStart < Date.now(),
      )) {
        const l = ctx.kit.leadIdOf(s);
        if (r.user.role !== 'admin' && l !== r.user.id) continue;
        (leads.get(l) || leads.set(l, []).get(l)).push(s);
      }
      return {
        trainers: [...leads]
          .map(([id, ss]) => {
            ss.sort((a, c) => a.plannedStart - c.plannedStart);
            let hours = 0,
              eve = 0,
              b2b = 0;
            const days = new Set();
            ss.forEach((s, i) => {
              hours += (s.plannedEnd - s.plannedStart) / 3600000;
              days.add(tz.dayKey(s.plannedStart));
              for (let t = s.plannedStart; t < s.plannedEnd; t += 900000)
                if (tz.parts(t).hh >= 17) eve += 0.25;
              const p = ss[i - 1];
              if (
                p &&
                s.plannedStart - p.plannedEnd < 900000 &&
                s.plannedStart >= p.plannedEnd - 60000 &&
                tz.dayKey(p.plannedStart) === tz.dayKey(s.plannedStart)
              )
                b2b++;
            });
            const sorted = [...days].sort();
            let streak = 0,
              run = 0,
              prev = null;
            for (const d of sorted) {
              run = prev && Math.round((new Date(d) - new Date(prev)) / DAY) === 1 ? run + 1 : 1;
              streak = Math.max(streak, run);
              prev = d;
            }
            const index = Math.min(100, Math.round(4 * hours + 6 * streak + 5 * eve + 10 * b2b));
            return {
              name: ctx.kit.userName(id),
              hours: Math.round(hours * 10) / 10,
              streak,
              eveningHours: Math.round(eve * 10) / 10,
              backToBack: b2b,
              index,
              level: index > 70 ? 'critical' : index >= 40 ? 'high' : 'fine',
            };
          })
          .sort((a, c) => c.index - a.index),
      };
    });
  },
});
