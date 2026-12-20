// B5-042: autonomous: two upcoming classes with the same lead whose times overlap are reported to admins once per pair.
import { autoUi } from '../../../core/kit.js';
const DEF = { horizonDays: 7 };
export default {
  id: 'trainer-double-book-guard',
  order: 352,
  group: 'autopilot3',
  codes: { 'B5-042': ['B', 'Trainer double-booking guard across the coming days'] },
  ui: autoUi('trainer-double-book-guard', {
    title: 'Trainer double-booking guard',
    summary:
      'Every 15 minutes: upcoming classes (draft or scheduled, not cancelled) in the horizon are grouped by lead — the substitute when one is assigned — and any two whose planned times overlap are reported with the minutes of overlap. One alert per pair.',
    def: DEF,
    labels: { horizonDays: 'Horizon (days)' },
    rows: 'overlaps',
    cols: [
      { key: 'lead', label: 'Lead' },
      { key: 'a', label: 'Class A' },
      { key: 'b', label: 'Class B' },
      { key: 'overlapMin', label: 'Overlap (min)' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const now = Date.now(),
        end = now + c.horizonDays * 86400000;
      const l = ctx.kit
        .sessionsWhere(
          s => ['draft', 'scheduled'].includes(s.status) && s.plannedEnd > now && s.plannedStart < end,
        )
        .sort((a, b) => a.plannedStart - b.plannedStart);
      const by = new Map();
      for (const s of l)
        (by.get(ctx.kit.leadIdOf(s)) || by.set(ctx.kit.leadIdOf(s), []).get(ctx.kit.leadIdOf(s))).push(s);
      const out = [];
      for (const [lead, arr] of by)
        for (let i = 0; i < arr.length; i++)
          for (let j = i + 1; j < arr.length && arr[j].plannedStart < arr[i].plannedEnd; j++)
            out.push({
              x: arr[i],
              y: arr[j],
              lead: ctx.kit.userName(lead),
              a: ctx.kit.cls(arr[i]).title,
              b: ctx.kit.cls(arr[j]).title,
              overlapMin: Math.round(
                (Math.min(arr[i].plannedEnd, arr[j].plannedEnd) - arr[j].plannedStart) / 60000,
              ),
            });
      return out;
    };
    ctx.kit.auto('trainer-double-book-guard', DEF, {
      ranges: { horizonDays: '1..60' },
      title: 'Trainer double-booking guard',
      every: [
        900000,
        c => {
          let n = 0;
          for (const o of find(c)) {
            const a = ctx.kit.alert({
              kind: 'trainer.double_booked',
              severity: 'warn',
              key: `b5dbl:${o.x.id}:${o.y.id}`,
              ttlMs: 7 * 86400000,
              text: `${o.lead} is booked for “${o.a}” and “${o.b}” at the same time (${o.overlapMin} min overlap).`,
            });
            if (!a.duplicate) n++;
          }
          return { alerted: n };
        },
      ],
      extra: r => ({
        overlaps:
          r.user.role === 'admin'
            ? find(ctx.kit.cfg('trainer-double-book-guard', DEF).get()).map(({ x, y, ...o }) => o)
            : [],
      }),
    });
  },
};
