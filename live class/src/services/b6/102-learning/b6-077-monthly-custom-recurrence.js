// B6-077: creates the next classes of a series monthly (same date, or “second Tuesday”) or on a custom set of weekdays every N weeks, skipping public holidays and clashes.
import { svc, act, kv, F } from '../../../lib/b6.js';
const DAY = 86400000;
export const nthWeekday = (y, m, wd, n) => {
  const first = new Date(Date.UTC(y, m, 1)).getUTCDay();
  const d = 1 + ((wd - first + 7) % 7) + (n - 1) * 7;
  return new Date(Date.UTC(y, m, d)).getUTCMonth() === m ? d : null;
};
export default svc({
  id: 'monthly-custom-recurrence',
  code: 'B6-077',
  group: 'sched6',
  order: 730,
  who: ['trainer', 'admin'],
  name: 'Monthly and custom-weekday recurrence with holiday skipping',
  closes: {
    'LC-027': [
      'B',
      'Monthly (date or nth weekday) and custom weekday-set recurrence, with holiday and clash skipping',
    ],
  },
  summary:
    'Based on the first class of the series. Monthly by date keeps the day of month (skipping months that lack it); monthly by weekday keeps “the Nth weekday”; custom repeats the chosen weekdays every N weeks. Dates on public holidays and times that clash for the trainer, room or cohort are skipped and listed.',
  actions: [
    act('make', 'Create series', 'POST', '/api/v1/classes/:cid/b6/recurrence', kv(), {
      fields: [
        F.sel('mode', 'Pattern', ['monthly-date', 'monthly-weekday', 'custom-weekdays'], 'monthly-date', {
          optional: false,
        }),
        F.num('count', 'How many classes', 6),
        F.text('weekdays', 'Weekdays 0-6 (Sun=0), comma separated, for custom'),
        F.num('everyWeeks', 'Every N weeks (custom)', 1),
        F.bool('skipHolidays', true),
      ],
    }),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/classes/:cid/b6/recurrence', { need: 'trainer', status: 201 }, r => {
      const c = ctx.classOf(r, r.params.cid);
      const b = ctx.validate(r.body, {
        mode: 'enum:monthly-date|monthly-weekday|custom-weekdays',
        count: 'int:1..36',
        weekdays: 'str:0..20?',
        everyWeeks: 'int:1..8?',
        skipHolidays: 'bool?',
      });
      const base = ctx.db.t('sessions').find(s => s.classId === c.id && s.seq === 1);
      if (!base) throw new ctx.HttpError(409, 'class_has_no_first_session');
      const len = base.plannedEnd - base.plannedStart;
      const tz = 3 * 3600000;
      const b0 = new Date(base.plannedStart + tz);
      const timeOfDay = (base.plannedStart + tz) % DAY;
      const wanted = [];
      const hol = new Set();
      for (const y of [
        b0.getUTCFullYear(),
        b0.getUTCFullYear() + 1,
        b0.getUTCFullYear() + 2,
        b0.getUTCFullYear() + 3,
      ])
        for (const h of ctx.b3?.holidays?.list(y) || []) hol.add(h.date);
      if (b.mode === 'monthly-date' || b.mode === 'monthly-weekday') {
        const wd = b0.getUTCDay(),
          nth = Math.ceil(b0.getUTCDate() / 7);
        for (let i = 1; wanted.length < b.count + 24 && i < 60; i++) {
          const y = b0.getUTCFullYear() + Math.floor((b0.getUTCMonth() + i) / 12),
            m = (b0.getUTCMonth() + i) % 12;
          const d =
            b.mode === 'monthly-date'
              ? new Date(Date.UTC(y, m, b0.getUTCDate())).getUTCMonth() === m
                ? b0.getUTCDate()
                : null
              : nthWeekday(y, m, wd, nth);
          if (d) wanted.push(Date.UTC(y, m, d) + timeOfDay - tz);
        }
      } else {
        const days = (b.weekdays || '')
          .split(',')
          .map(Number)
          .filter(n => n >= 0 && n <= 6);
        if (!days.length) throw new ctx.HttpError(400, 'weekdays_required');
        const startDay = Date.UTC(b0.getUTCFullYear(), b0.getUTCMonth(), b0.getUTCDate());
        const weekStart = startDay - b0.getUTCDay() * DAY;
        for (let w = 0; wanted.length < b.count + 40 && w < 200; w += b.everyWeeks || 1)
          for (const d of [...days].sort()) {
            const t = weekStart + (w * 7 + d) * DAY + timeOfDay - tz;
            if (t > base.plannedStart) wanted.push(t);
          }
      }
      const created = [],
        skipped = [];
      let seq = ctx.db.t('sessions').count(s => s.classId === c.id);
      for (const start of wanted) {
        if (created.length >= b.count) break;
        const date = new Date(start + tz).toISOString().slice(0, 10);
        if (b.skipHolidays !== false && hol.has(date)) {
          skipped.push({ start, why: 'public_holiday' });
          continue;
        }
        const end = start + len;
        const cf = ctx.conflicts.find({
          leadId: c.leadId,
          coIds: c.coIds,
          cohortId: c.cohortId,
          roomId: c.roomId,
          start,
          end,
        });
        if (cf.length) {
          skipped.push({ start, why: 'conflict' });
          continue;
        }
        created.push(
          ctx.db.t('sessions').insert({
            classId: c.id,
            seq: ++seq,
            plannedStart: start,
            plannedEnd: end,
            actualStart: null,
            actualEnd: null,
            status: 'scheduled',
            substituteLeadId: null,
          }),
        );
      }
      ctx.log.audit(
        r,
        'b6.recurrence.created',
        { mode: b.mode, created: created.length, skipped: skipped.length },
        c.id,
      );
      return { created: created.map(s => ({ id: s.id, seq: s.seq, plannedStart: s.plannedStart })), skipped };
    });
  },
});
