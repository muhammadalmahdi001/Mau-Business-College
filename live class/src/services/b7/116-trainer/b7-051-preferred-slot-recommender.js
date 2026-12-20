// B7-051: free class slots in the next two weeks ranked by how well this cohort has actually attended at that weekday and hour.
import { svc, get, tbl, F, nairobi, DAY_MS, round } from '../../../lib/b7.js';
export const suggestSlots = (ctx, { cohortId, leadId, durationMin = 60, horizonDays = 14, limit = 10 }) => {
  const m = ctx.kit.matrix({ cohortId });
  const bucket = new Map();
  let tot = { a: 0, n: 0 };
  for (const s of m.sessions) {
    const d = nairobi(s.actualStart || s.plannedStart);
    const k = d.getUTCDay() + ':' + d.getUTCHours();
    let a = 0,
      n = 0;
    for (const u of m.students) {
      const st = m.status(s.id, u);
      if (ctx.kit.ATTENDED.includes(st)) {
        a++;
        n++;
      } else if (st === 'absent') n++;
    }
    const b = bucket.get(k) || { a: 0, n: 0, classes: 0 };
    b.a += a;
    b.n += n;
    b.classes++;
    bucket.set(k, b);
    tot.a += a;
    tot.n += n;
  }
  const overall = tot.n ? tot.a / tot.n : 0.75;
  const hol = new Set();
  for (const y of [new Date().getUTCFullYear(), new Date().getUTCFullYear() + 1])
    for (const h of ctx.b3?.holidays?.list(y) || []) hol.add(h.date);
  const out = [];
  const day0 = Math.floor((Date.now() + 3 * 3600000) / DAY_MS) * DAY_MS - 3 * 3600000;
  for (let d = 1; d <= horizonDays; d++) {
    const base = day0 + d * DAY_MS;
    const wd = nairobi(base + 12 * 3600000).getUTCDay();
    if (
      wd === 0 ||
      wd === 6 ||
      hol.has(
        nairobi(base + 12 * 3600000)
          .toISOString()
          .slice(0, 10),
      )
    )
      continue;
    for (let h = 8; h <= 16; h++) {
      const start = base + h * 3600000,
        end = start + durationMin * 60000;
      if (nairobi(end).getUTCHours() * 60 + nairobi(end).getUTCMinutes() > 18 * 60) continue;
      if (ctx.conflicts.find({ leadId, coIds: [], cohortId, roomId: null, start, end }).length) continue;
      const b = bucket.get(wd + ':' + h);
      const rate = b && b.classes >= 2 && b.n ? b.a / b.n : null;
      out.push({
        start,
        end,
        weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][wd],
        hour: h,
        expectedAttendancePct: round(100 * (rate ?? overall), 0),
        basis:
          rate === null
            ? 'cohort average (no history at this slot)'
            : `${b.classes} past class(es) at this slot`,
      });
    }
  }
  return out
    .sort((a, b) => b.expectedAttendancePct - a.expectedAttendancePct || a.start - b.start)
    .slice(0, limit);
};
export default svc({
  id: 'preferred-slot-recommender',
  code: 'B7-051',
  group: 'trainer7',
  order: 872,
  who: ['trainer', 'admin'],
  name: 'Preferred-slot recommender: free slots ranked by this cohort’s real attendance at that weekday and hour',
  summary:
    'Candidate slots are weekday hours 08:00–17:00 (ending by 18:00) in the next 14 days, minus public holidays and anything that clashes for the trainer or the cohort. Each is scored with the cohort’s historical attendance at the same weekday and hour (needs two past classes there; otherwise the cohort average) and the best ten are shown with their basis.',
  actions: [
    get(
      'Suggest slots',
      '/api/v1/b7/trainer/slot-suggestions',
      tbl(
        'slots',
        'start|Start|time',
        'weekday|Day',
        'expectedAttendancePct|Expected attendance %',
        'basis|Basis',
      ),
      {
        fields: [
          F.cohort({ optional: false }),
          F.num('durationMin', 'Length (minutes)', 60),
          { name: 'leadId', label: 'Trainer (default: you)', ref: 'trainers', optional: true },
        ],
      },
    ),
  ],
  init(ctx) {
    ctx.b7 = ctx.b7 || {};
    ctx.b7.suggestSlots = o => suggestSlots(ctx, o);
    ctx.route(
      'GET',
      '/api/v1/b7/trainer/slot-suggestions',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const cohortId = r.query.cohortId;
        if (!cohortId) throw new ctx.HttpError(400, 'cohortId_required');
        ctx.kit.needCohort(r, cohortId);
        const leadId = r.query.leadId || r.user.id;
        return {
          slots: suggestSlots(ctx, {
            cohortId,
            leadId,
            durationMin: Math.max(15, Math.min(240, +r.query.durationMin || 60)),
          }),
        };
      },
    );
  },
});
