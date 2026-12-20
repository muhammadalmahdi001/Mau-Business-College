// B7-066: before moving a class, the expected attendance at the new weekday and hour compared with the current one, from the cohort’s own history.
import { svc, get, kv, F, nairobi, round } from '../../../lib/b7.js';
export default svc({
  id: 'reschedule-attendance-estimate',
  code: 'B7-066',
  group: 'analytics7',
  order: 905,
  who: ['trainer', 'admin'],
  name: 'Reschedule attendance estimate: expected attendance at a proposed new slot against the current one',
  summary:
    'Uses the cohort’s past attendance at the same weekday and hour. Needs two earlier classes in a slot to use it, else falls back to the cohort average and says so. Shows both estimates and the expected change in students present, so a move can be judged before it is made.',
  actions: [
    get('Compare slots', '/api/v1/b7/trainer/reschedule-estimate', kv('result'), {
      fields: [
        { name: 'sid', label: 'Class to move', ref: 'sessions', optional: false },
        { name: 'newStart', label: 'New start (date and time)', type: 'datetime', optional: false },
      ],
    }),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b7/trainer/reschedule-estimate',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const s = ctx.db.t('sessions').get(r.query.sid);
        if (!s) throw new ctx.HttpError(404, 'session_not_found');
        const c = ctx.kit.cls(s);
        ctx.kit.needCohort(r, c.cohortId);
        const ns = Date.parse(r.query.newStart);
        if (!Number.isFinite(ns)) throw new ctx.HttpError(400, 'bad_newStart');
        const m = ctx.kit.matrix({ cohortId: c.cohortId });
        const buckets = new Map();
        let ta = 0,
          tn = 0;
        for (const x of m.sessions) {
          const d = nairobi(x.actualStart || x.plannedStart);
          const k = d.getUTCDay() + ':' + d.getUTCHours();
          let a = 0,
            n = 0;
          for (const u of m.students) {
            const st = m.status(x.id, u);
            if (ctx.kit.ATTENDED.includes(st)) {
              a++;
              n++;
            } else if (st === 'absent') n++;
          }
          const b = buckets.get(k) || { a: 0, n: 0, c: 0 };
          b.a += a;
          b.n += n;
          b.c++;
          buckets.set(k, b);
          ta += a;
          tn += n;
        }
        const overall = tn ? ta / tn : null;
        const est = t => {
          const d = nairobi(t);
          const b = buckets.get(d.getUTCDay() + ':' + d.getUTCHours());
          return b && b.c >= 2 && b.n
            ? { rate: b.a / b.n, basis: b.c + ' past class(es) at this slot' }
            : {
                rate: overall,
                basis:
                  overall === null
                    ? 'no history at all'
                    : 'cohort average (fewer than 2 classes at this slot)',
              };
        };
        const cur = est(s.plannedStart),
          nw = est(ns);
        const size = m.students.length;
        return {
          result: {
            students: size,
            currentSlot: cur.rate === null ? null : round(100 * cur.rate, 0) + '% (' + cur.basis + ')',
            newSlot: nw.rate === null ? null : round(100 * nw.rate, 0) + '% (' + nw.basis + ')',
            expectedChangeInStudents:
              cur.rate === null || nw.rate === null ? null : round((nw.rate - cur.rate) * size, 1),
          },
        };
      },
    );
  },
});
